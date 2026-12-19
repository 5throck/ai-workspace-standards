/**
 * Encrypted environment-variable store (design 2026-12-19 co-workspace environment variables
 * §2, §4, §5, §7). Owns a WAL connection to `<dataDir>/tenants/registry.db` (migration v6
 * tables) and exposes a clean service API for the HTTP route layer.
 *
 * Security invariants:
 *   - secret values are never returned by any list/status/import/export helper or error;
 *   - every row's associated data binds install id, row id, scope, name, kind and version;
 *   - delete / purge / kind change runs `PRAGMA secure_delete = ON`, checkpoint(TRUNCATE) and
 *     VACUUM with bounded retries;
 *   - audit details carry names, versions, counts and reason codes only.
 */

import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AuditLog } from "./hardening";
import { HttpError } from "./http";
import { auditSafeEnvName, validateEnvName } from "./env-names";
import { classifyVariable, type VariableClassification } from "./variable-classify";
import {
  decryptHistoryValue,
  decryptValue,
  dekAssociatedData,
  encryptHistoryValue,
  encryptValue,
  kcvMatches,
  computeKcv,
  deriveSubkeys,
  unwrapDek,
  valueSizeBucket,
  VariableCryptoError,
  wrapDek,
  type EncryptedValue,
  type ValueSizeBucket,
} from "./variable-crypto";
import { formatEnvExport, parseEnvFile, type ExportVariableInput, type ParsedEnvEntry } from "./variable-import";
import { parseKeyring, type ParsedKeyring } from "./variable-ring";
import { REGISTRY_MIGRATION_STEPS, runMigrations } from "./migrations";

export type VariableScope = "platform" | "team" | "personal";
export type VariableKind = "plain" | "secret";
export const CALLER_KINDS = ["session", "admin", "bearer", "attach", "none"] as const;
export type CallerKind = (typeof CALLER_KINDS)[number];
export type InjectableCallerKind = Exclude<CallerKind, "none">;

export const DEFAULT_INJECT_FOR: Record<VariableKind, InjectableCallerKind[]> = {
  plain: ["session", "bearer", "attach"],
  secret: ["session", "bearer"],
};

export const MAX_VALUE_BYTES = 4096;
export const MAX_DESCRIPTION_CHARS = 200;
export const MAX_ROWS_PER_SCOPE = 100;
export const MAX_HISTORY_VERSIONS = 10;

/**
 * Reserved managed secret names (design §8 optional migrations). Managed rows live in the
 * same encrypted store as user variables but are never writable through the normal store or
 * API write path, are always `kind = 'secret'` with `inject_for = []` (never delivered via
 * store injection), and carry no plaintext value or ciphertext in any response or audit.
 */
export const MANAGED_PROVIDER_KEY_NAME = "CO_WORKSPACE_LLM_API_KEY";
export const MANAGED_ATTACH_KEY_NAME = "CO_WORKSPACE_ATTACH_LLM_API_KEY";
export type ManagedSecretName = typeof MANAGED_PROVIDER_KEY_NAME | typeof MANAGED_ATTACH_KEY_NAME;

export function isManagedSecretName(name: unknown): name is ManagedSecretName {
  return name === MANAGED_PROVIDER_KEY_NAME || name === MANAGED_ATTACH_KEY_NAME;
}

export type ManagedSecretBlockReason =
  | "no_ring"
  | "isolation_not_docker"
  | "install_mismatch"
  | "ring_unusable"
  | "kek_rotation_required";

export interface WriteManagedSecretInput {
  scope: VariableScope;
  scopeId: string;
  name: string;
  value: string;
  actor?: string;
}

export interface WriteManagedSecretResult {
  id: string;
  scope: VariableScope;
  scopeId: string;
  name: ManagedSecretName;
  kind: "secret";
  version: number;
  injectFor: [];
  description: string | null;
  createdAt: string;
  updatedAt: string;
  valueBytes: number;
  action: "variable.create" | "variable.replace";
}

export interface ReadManagedSecretInput {
  scope: VariableScope;
  scopeId: string;
  name: string;
  actor?: string;
}

export interface ManagedSecretReadResult {
  exists: boolean;
  ok: boolean;
  value?: string;
  reason?: SealedReason;
  version?: number;
}

export type SealedReason = "missing_version" | "auth_failed";

export class VariableSealedError extends HttpError {
  readonly sealedReason: SealedReason;
  constructor(reason: SealedReason) {
    super(503, "variable is sealed", "variables_sealed");
    this.name = "VariableSealedError";
    this.sealedReason = reason;
  }
}

export interface StoredVariableRow {
  id: string;
  scope: VariableScope;
  scopeId: string;
  name: string;
  kind: VariableKind;
  ciphertext: Buffer;
  nonce: Buffer;
  wrappedDek: Buffer;
  wrapNonce: Buffer;
  kekVersion: number;
  valueBytes: number;
  injectFor: InjectableCallerKind[];
  description: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  lastInjectedAt: string | null;
}

export interface VariableMetadata {
  id: string;
  scope: VariableScope;
  scopeId: string;
  name: string;
  kind: VariableKind;
  injectFor: InjectableCallerKind[];
  description: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  lastInjectedAt: string | null;
  /** Only secrets expose a bucket; exact value_bytes stays server-side. */
  sizeBucket?: ValueSizeBucket;
}

export interface VariableListEntry extends VariableMetadata {
  /** Present only for plain rows when revealPlain was requested and decryption succeeded. */
  value?: string;
  sealed?: boolean;
  sealedReason?: SealedReason;
}

export interface EffectiveVariable extends VariableListEntry {
  source: VariableScope;
  /** Earlier layers shadowed by this row (metadata only). */
  overrides: Array<{ id: string; scope: VariableScope; scopeId: string; version: number }>;
}

export interface DecryptResult {
  ok: boolean;
  value?: string;
  reason?: SealedReason;
}

export interface WriteVariableInput {
  scope: VariableScope;
  scopeId: string;
  name: string;
  value?: string;
  kind?: VariableKind;
  expectedVersion?: number;
  description?: string | null;
  injectFor?: string[];
  actor?: string;
  /** Route override; otherwise store checks the tenants table for an attached tenant. */
  isAttachTenant?: boolean;
}

export interface WriteVariableResult {
  id: string;
  scope: VariableScope;
  scopeId: string;
  name: string;
  kind: VariableKind;
  version: number;
  injectFor: InjectableCallerKind[];
  description: string | null;
  createdAt: string;
  updatedAt: string;
  valueBytes: number;
  sizeBucket?: ValueSizeBucket;
  classification: VariableClassification;
  classificationOverridden: boolean;
  warnings: string[];
  shortSecretWarning?: string;
  warning?: string;
  action: "variable.create" | "variable.replace" | "variable.kind.change";
}

export interface DeleteVariableInput {
  scope: VariableScope;
  scopeId: string;
  name: string;
  expectedVersion?: number;
  version?: number;
  actor?: string;
}

export interface VariableHistoryEntry {
  version: number;
  createdAt: string;
  createdBy: string | null;
}

export interface VariableHistoryListing {
  name: string;
  kind: VariableKind;
  currentVersion: number;
  /** Creation time of the current live row (incarnation bound for the audit timeline). */
  createdAt: string;
  /** Metadata for rollbackable history versions, newest first. Never carries values or ciphertext. */
  entries: VariableHistoryEntry[];
}

export interface RollbackVariableInput {
  scope: VariableScope;
  scopeId: string;
  name: string;
  version: number;
  expectedVersion: number;
  actor?: string;
}

export interface RollbackVariableResult {
  id: string;
  scope: VariableScope;
  scopeId: string;
  name: string;
  kind: VariableKind;
  version: number;
  injectFor: InjectableCallerKind[];
  description: string | null;
  createdAt: string;
  updatedAt: string;
  valueBytes: number;
  action: "variable.replace";
  /** History version whose value was restored into the new live version. */
  rolledBackTo: number;
}

/** Rotation (design §7): result metadata only — never key material, DEKs or values. */
export interface RewrapVariablesResult {
  activeVersion: number;
  /** DEK rows rewrapped across variables and variable_history (CAS successes). */
  rewrapped: number;
  /** Remaining non-active rows per KEK version after the attempt (variables + history). */
  remainingByVersion: Record<string, number>;
}

export interface RewrapCasHookInfo {
  kind: "variable" | "history";
  table: "variables" | "variable_history";
  /** Row id for variables; variable_id for history rows. */
  id: string;
  /** Live row version or history version. */
  version: number;
  kekVersion: number;
}

export interface RewrapVariablesOptions {
  actor?: string;
  /** Test hook (optional): runs after the new DEK wrap is computed and before the CAS UPDATE. */
  onBeforeCas?: (info: RewrapCasHookInfo) => void;
}

/** Purge-sealed (design §7): deletes undecryptable rows only, or all rows on install mismatch. */
export interface PurgeSealedOptions {
  actor?: string;
}

export interface PurgeSealedResult {
  /** Deleted live variable rows. */
  count: number;
  /** Deleted variable_history entries (including history of deleted rows). */
  historyDeleted: number;
  /** True when an install-id mismatch was resolved by adopting the ring's install id. */
  installAdopted: boolean;
}

export interface ImportVariablesInput {
  scope: VariableScope;
  scopeId: string;
  text: string;
  dryRun?: boolean;
  expectedVersions?: Record<string, number> | Array<{ name: string; expectedVersion: number }>;
  actor?: string;
  isAttachTenant?: boolean;
}

export interface ImportItem {
  name: string;
  line: number;
  /** Existing row version, or 0 when the row is new. */
  version: number;
  /** Value to send back on confirm. */
  expectedVersion: number;
}

export interface ImportRejectedItem {
  name?: string;
  line?: number;
  reason: string;
  lines?: number[];
  firstLine?: number;
}

export interface ImportVariablesResult {
  ok: boolean;
  dryRun: boolean;
  applied: boolean;
  counts: {
    total: number;
    added: number;
    changed: number;
    unchanged: number;
    replace: number;
    rejected: number;
  };
  added: ImportItem[];
  changed: ImportItem[];
  unchanged: ImportItem[];
  replace: ImportItem[];
  rejected: ImportRejectedItem[];
  errors: Array<{ line?: number; name?: string; reason: string; firstLine?: number; lines?: number[] }>;
}

export interface VariableStatusResult {
  sealed: {
    missing_version: Record<string, number>;
    auth_failed: Record<string, number>;
  };
  /** Flat aliases for callers that read counts directly from the status result. */
  missing_version: Record<string, number>;
  auth_failed: Record<string, number>;
  scrubSealedTeams: Array<{
    tenantId: string;
    runtime: string;
    sealedAt: string;
    tenant_id: string;
    sealed_at: string;
  }>;
  processExposedVersions: number[];
  installMismatch: boolean;
}

export interface VariableListOptions {
  revealPlain?: boolean;
  actor?: string;
}

export interface EffectiveListOptions extends VariableListOptions {
  /** When set, include and resolve the personal layer for this principal. */
  principal?: string;
  /** When set, skip effective rows whose inject_for does not include this caller kind. */
  callerKind?: CallerKind;
  /** Default true when principal is set. */
  includePersonal?: boolean;
}

export interface VariableBootInit {
  audit?: AuditLog;
  ring?: ParsedKeyring | null;
  ringError?: string | null;
  ringSource?: "file" | "env" | null;
  variablesMode?: "off" | "store" | "inject";
  isolation?: "process" | "docker";
  processAck?: boolean;
}

export interface VariableBootResult {
  ringLoaded: boolean;
  ringError?: string;
  activeVersion: number | null;
  installId: string | null;
  installMismatch: boolean;
  failedVersions: number[];
  activeKcvMismatch: boolean;
  exposedVersions: number[];
  processAckRecorded: boolean;
}

export interface VariableStoreInit extends VariableBootInit {
  dataDir: string;
  audit?: AuditLog;
}

interface DbVariableRow {
  id: string;
  scope: VariableScope;
  scope_id: string;
  name: string;
  kind: VariableKind;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrapped_dek: Uint8Array;
  wrap_nonce: Uint8Array;
  kek_version: number;
  value_bytes: number;
  inject_for: string;
  description: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  last_injected_at: string | null;
}

interface DbHistoryRow {
  version: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrapped_dek: Uint8Array;
  wrap_nonce: Uint8Array;
  kek_version: number;
  value_bytes: number;
  created_at: string;
  created_by: string | null;
}

class WriteRefused extends Error {
  constructor(
    readonly reason: string,
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "WriteRefused";
  }
}

interface PreparedWrite {
  scope: VariableScope;
  scopeId: string;
  name: string;
  existing: StoredVariableRow | null;
  id: string;
  kind: VariableKind;
  value: string;
  injectFor: InjectableCallerKind[];
  description: string | null;
  version: number;
  classification: VariableClassification;
  classificationOverridden: boolean;
  warnings: string[];
  shortSecretWarning?: string;
  actor: string;
}

interface AppliedWrite {
  result: WriteVariableResult;
  existing: StoredVariableRow | null;
  changedForCheckpoint: boolean;
}

const CHECKPOINT_RETRIES = 3;
const CHECKPOINT_RETRY_MS = 25;
const BUSY_TIMEOUT_MS = 500;

function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* best effort */
  }
}

function normalizeInjectFor(raw: string): InjectableCallerKind[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is InjectableCallerKind =>
      v === "session" || v === "admin" || v === "bearer" || v === "attach",
    );
  } catch {
    return [];
  }
}

function rowToStored(row: DbVariableRow): StoredVariableRow {
  return {
    id: row.id,
    scope: row.scope,
    scopeId: row.scope_id,
    name: row.name,
    kind: row.kind,
    ciphertext: Buffer.from(row.ciphertext),
    nonce: Buffer.from(row.nonce),
    wrappedDek: Buffer.from(row.wrapped_dek),
    wrapNonce: Buffer.from(row.wrap_nonce),
    kekVersion: Number(row.kek_version),
    valueBytes: Number(row.value_bytes),
    injectFor: normalizeInjectFor(row.inject_for),
    description: row.description ?? null,
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by ?? null,
    lastInjectedAt: row.last_injected_at ?? null,
  };
}

export function toVariableMetadata(row: StoredVariableRow): VariableMetadata {
  return {
    id: row.id,
    scope: row.scope,
    scopeId: row.scopeId,
    name: row.name,
    kind: row.kind,
    injectFor: [...row.injectFor],
    description: row.description,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    lastInjectedAt: row.lastInjectedAt,
    ...(row.kind === "secret" ? { sizeBucket: valueSizeBucket(row.valueBytes) } : {}),
  };
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== "string") throw new HttpError(400, `${label} must be a string`);
  return value;
}

export class VariableStore {
  readonly db: Database;
  readonly registryPath: string;
  private audit?: AuditLog;
  private ring: ParsedKeyring | null = null;
  private ringError: string | null = null;
  private activeVersion: number | null = null;
  private installMismatch = false;
  private failedVersions = new Set<number>();
  private activeKcvMismatch = false;
  private exposedVersions: number[] = [];
  private variablesMode: "off" | "store" | "inject" = "off";
  private isolation: "process" | "docker" = "process";
  private processAck = false;
  private checkpointPending = false;
  private bootResult: VariableBootResult = {
    ringLoaded: false,
    activeVersion: null,
    installId: null,
    installMismatch: false,
    failedVersions: [],
    activeKcvMismatch: false,
    exposedVersions: [],
    processAckRecorded: false,
  };

  constructor(init: VariableStoreInit) {
    const dir = join(init.dataDir, "tenants");
    mkdirSync(dir, { recursive: true });
    this.registryPath = join(dir, "registry.db");
    this.db = new Database(this.registryPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA secure_delete = ON;");
    this.db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.audit = init.audit;
    this.ensureSchema();
    this.db
      .query("INSERT OR IGNORE INTO variable_meta (id, install_id, process_exposed_versions) VALUES (1, NULL, '[]')")
      .run();
    this.initializeBoot(init);
  }

  /** Standalone use: create the minimal registry base table and run registry migrations. */
  private ensureSchema(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS tenants (
      tenant_id TEXT PRIMARY KEY,
      variant TEXT NOT NULL,
      status TEXT NOT NULL,
      name TEXT,
      owner_principal TEXT,
      key TEXT,
      created_at TEXT NOT NULL,
      data TEXT NOT NULL
    );`);
    runMigrations(this.db, REGISTRY_MIGRATION_STEPS);
  }

  private getMeta(): { install_id: string | null; process_exposed_versions: string } {
    return this.db
      .query("SELECT install_id, process_exposed_versions FROM variable_meta WHERE id = 1")
      .get() as { install_id: string | null; process_exposed_versions: string };
  }

  private parseExposed(raw: string): number[] {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return [...new Set(parsed.filter((v): v is number => typeof v === "number" && Number.isInteger(v) && v > 0))].sort(
        (a, b) => a - b,
      );
    } catch {
      return [];
    }
  }

  private initializeBoot(init: VariableBootInit): void {
    this.variablesMode = init.variablesMode ?? "off";
    this.isolation = init.isolation ?? "process";
    this.processAck = init.processAck === true;
    this.ringError = init.ringError ?? null;
    if (init.ring) {
      this.ring = init.ring;
      this.activeVersion = init.ring.activeVersion;
      const installB64 = init.ring.installId.toString("base64");
      const meta = this.getMeta();
      if (meta.install_id === null || meta.install_id === undefined) {
        this.db.query("UPDATE variable_meta SET install_id = ? WHERE id = 1").run(installB64);
      } else if (meta.install_id !== installB64) {
        this.installMismatch = true;
      }
      if (!this.installMismatch) {
        const versions = [...init.ring.keys.keys()].sort((a, b) => a - b);
        for (const version of versions) {
          const kek = init.ring.keys.get(version)!;
          const kcv = computeKcv(deriveSubkeys(kek, init.ring.installId).kcvKey, init.ring.installId);
          const stored = this.db.query("SELECT kcv FROM variable_keys WHERE kek_version = ?").get(version) as
            | { kcv: Uint8Array }
            | null;
          if (!stored) {
            this.db.query("INSERT INTO variable_keys (kek_version, kcv) VALUES (?, ?)").run(version, kcv);
          } else if (!kcvMatches(Buffer.from(stored.kcv), kcv)) {
            this.failedVersions.add(version);
            if (version === init.ring.activeVersion) this.activeKcvMismatch = true;
          }
        }
      }
      this.exposedVersions = this.parseExposed(this.getMeta().process_exposed_versions);

      if (
        this.isolation === "process" &&
        this.processAck &&
        !this.installMismatch &&
        !this.activeKcvMismatch &&
        this.secretRowCount() === 0
      ) {
        this.recordAudit("system", "variables.process_ack", "variables");
        const merged = [...new Set([...this.exposedVersions, ...init.ring.keys.keys()])].sort((a, b) => a - b);
        this.db
          .query("UPDATE variable_meta SET process_exposed_versions = ? WHERE id = 1")
          .run(JSON.stringify(merged));
        this.exposedVersions = merged;
        this.bootResult.processAckRecorded = true;
        console.warn(
          `[co-workspace] process isolation with CO_WORKSPACE_VARS_PROCESS_ACK=1: plain variables may be injected; ` +
            `no secret rows exist, and every ring KEK version is recorded as process-exposed (${merged.join(",")}).`,
        );
      }
      this.recordKeyringLoadAudit(init.ring);
    }

    // Flag audit: emit only when the current mode differs from the last recorded mode.
    const mode = this.variablesMode;
    const lastMode = this.lastRecordedVariableFlag() ?? "off";
    if (lastMode !== mode && (mode === "off" || this.ring !== null)) {
      this.recordAudit("system", "variables.flag", "variables", `from=${lastMode} to=${mode}`);
    }

    // Boot retry of any pending checkpoint; still busy is audited, never treated as done.
    const bootOk = this.tryCheckpoint();
    if (!bootOk) {
      this.checkpointPending = true;
      this.recordAudit("system", "variables.checkpoint.busy", "variables", "db=registry");
    }

    const meta = this.getMeta();
    this.bootResult = {
      ...this.bootResult,
      ringLoaded: this.ring !== null,
      ringError: this.ringError ?? undefined,
      activeVersion: this.activeVersion,
      installId: meta.install_id ?? null,
      installMismatch: this.installMismatch,
      failedVersions: [...this.failedVersions].sort((a, b) => a - b),
      activeKcvMismatch: this.activeKcvMismatch,
      exposedVersions: [...this.exposedVersions],
    };
  }

  private lastRecordedVariableFlag(): string | null {
    if (!this.audit) return null;
    try {
      const res = this.audit.query({ action: "variables.flag", page: 1, size: 1 });
      const detail = res.entries[0]?.detail ?? "";
      const match = /to=([a-z]+)/.exec(detail);
      return match?.[1] ?? null;
    } catch {
      return null;
    }
  }

  private recordKeyringLoadAudit(ring: ParsedKeyring): void {
    const versionRows = this.db
      .query(
        `SELECT v, COUNT(*) AS n FROM (
          SELECT kek_version AS v FROM variables
          UNION ALL
          SELECT kek_version AS v FROM variable_history
        ) GROUP BY v`,
      )
      .all() as Array<{ v: number; n: number }>;
    const counts = new Map<number, number>();
    for (const r of versionRows) counts.set(Number(r.v), Number(r.n));
    const versions = [...new Set([...ring.keys.keys(), ...counts.keys()])].sort((a, b) => a - b);
    for (const v of ring.keys.keys()) if (!counts.has(v)) counts.set(v, 0);
    const ringVersions = [...ring.keys.keys()].sort((a, b) => a - b);
    const rowsDetail = versions.map((v) => `${v}:${counts.get(v) ?? 0}`).join(",");
    this.recordAudit(
      "system",
      "variables.keyring.load",
      "variables",
      `active=${ring.activeVersion} versions=${ringVersions.join(",")} rows=${rowsDetail}`,
    );
  }

  private recordAudit(actor: string, action: string, target?: string, detail?: string): void {
    try {
      this.audit?.record(actor, action, target, detail);
    } catch {
      /* audit failure must not hide the primary error; boot callers still see refused state */
    }
  }

  getBootResult(): VariableBootResult {
    return { ...this.bootResult, failedVersions: [...this.bootResult.failedVersions] };
  }

  get activeVersionValue(): number | null {
    return this.activeVersion;
  }

  get installMismatchState(): boolean {
    return this.installMismatch;
  }

  /** True when a parsed ring with a present active KEK version is loaded (even if sealed). */
  get hasActiveRing(): boolean {
    return this.ring !== null && this.activeVersion !== null && this.ring.keys.has(this.activeVersion);
  }

  /**
   * Why a managed secret write is unavailable right now, or null when writable. Managed
   * migrations skip on any non-null reason; writes throw the matching typed error.
   */
  managedSecretBlockReason(): ManagedSecretBlockReason | null {
    if (!this.hasActiveRing) return "no_ring";
    if (this.isolation !== "docker") return "isolation_not_docker";
    if (this.installMismatch) return "install_mismatch";
    if (this.activeKcvMismatch || this.failedVersions.has(this.activeVersion!)) return "ring_unusable";
    if (this.isActiveVersionExposed()) return "kek_rotation_required";
    return null;
  }

  canWriteManagedSecret(): boolean {
    return this.managedSecretBlockReason() === null;
  }

  get processExposedVersions(): number[] {
    return [...this.exposedVersions];
  }

  isActiveVersionExposed(): boolean {
    return this.activeVersion !== null && this.exposedVersions.includes(this.activeVersion);
  }

  /** Rows under versions missing from the ring or failed at boot are sealed as missing_version. */
  isRowSealedMissingVersion(row: StoredVariableRow): boolean {
    if (!this.ring || this.installMismatch) return true;
    if (!this.ring.keys.has(row.kekVersion)) return true;
    if (this.failedVersions.has(row.kekVersion)) return true;
    return false;
  }

  tryDecrypt(row: StoredVariableRow): DecryptResult {
    if (this.isRowSealedMissingVersion(row)) return { ok: false, reason: "missing_version" };
    const kek = this.ring!.keys.get(row.kekVersion)!;
    try {
      const value = decryptValue({
        kek,
        installId: this.ring!.installId,
        id: row.id,
        scope: row.scope,
        scopeId: row.scopeId,
        name: row.name,
        kind: row.kind,
        version: row.version,
        kekVersion: row.kekVersion,
        ciphertext: row.ciphertext,
        nonce: row.nonce,
        wrappedDek: row.wrappedDek,
        wrapNonce: row.wrapNonce,
      });
      return { ok: true, value };
    } catch (err) {
      const reason: SealedReason =
        err instanceof VariableCryptoError && err.reason === "missing_version" ? "missing_version" : "auth_failed";
      return { ok: false, reason };
    }
  }

  private recordDecryptFailure(row: StoredVariableRow, reason: SealedReason, actor?: string): void {
    this.recordAudit(
      actor ?? "system",
      "variable.decrypt.failed",
      `${row.scope}:${row.scopeId}`,
      `name=${row.name} reason=${reason}`,
    );
  }

  /** Decrypt a row for a read path; audits and omits the value on failure. */
  decryptRow(row: StoredVariableRow, actor?: string): DecryptResult {
    const result = this.tryDecrypt(row);
    if (!result.ok && result.reason) this.recordDecryptFailure(row, result.reason, actor);
    return result;
  }

  /** Decrypt a row or throw 503 variables_sealed (audits the failure). */
  decryptRowForRead(row: StoredVariableRow, actor?: string): string {
    const result = this.decryptRow(row, actor);
    if (!result.ok) throw new VariableSealedError(result.reason ?? "auth_failed");
    return result.value!;
  }

  readPlainValue(row: StoredVariableRow, actor?: string): string {
    return this.decryptRowForRead(row, actor);
  }

  getKekForVersion(version: number): Buffer | null {
    const kek = this.ring?.keys.get(version);
    return kek ? Buffer.from(kek) : null;
  }

  private requireWritableRing(): { ring: ParsedKeyring; kek: Buffer; active: number } {
    if (this.installMismatch || !this.ring || this.activeVersion === null) {
      throw new HttpError(503, "variables_sealed", "variables_sealed");
    }
    if (this.activeKcvMismatch || this.failedVersions.has(this.activeVersion)) {
      throw new HttpError(503, "variables_sealed", "variables_sealed");
    }
    const kek = this.ring.keys.get(this.activeVersion);
    if (!kek) throw new HttpError(503, "variables_sealed", "variables_sealed");
    return { ring: this.ring, kek, active: this.activeVersion };
  }

  // ── Raw row access ────────────────────────────────────────────────────────────

  listRows(scope: VariableScope, scopeId: string): StoredVariableRow[] {
    const rows = this.db
      .query("SELECT * FROM variables WHERE scope = ? AND scope_id = ? ORDER BY name ASC")
      .all(scope, scopeId) as DbVariableRow[];
    return rows.map(rowToStored);
  }

  listAllRows(): StoredVariableRow[] {
    const rows = this.db.query("SELECT * FROM variables ORDER BY scope ASC, scope_id ASC, name ASC").all() as DbVariableRow[];
    return rows.map(rowToStored);
  }

  getRowById(id: string): StoredVariableRow | null {
    const row = this.db.query("SELECT * FROM variables WHERE id = ?").get(id) as DbVariableRow | null;
    return row ? rowToStored(row) : null;
  }

  getRowByName(scope: VariableScope, scopeId: string, name: string): StoredVariableRow | null {
    const row = this.db
      .query("SELECT * FROM variables WHERE scope = ? AND scope_id = ? AND name = ?")
      .get(scope, scopeId, name) as DbVariableRow | null;
    return row ? rowToStored(row) : null;
  }

  countRows(scope: VariableScope, scopeId: string): number {
    const row = this.db
      .query("SELECT COUNT(*) AS n FROM variables WHERE scope = ? AND scope_id = ?")
      .get(scope, scopeId) as { n: number };
    return Number(row.n);
  }

  // ── Managed reserved secret rows (design §8 optional migrations) ──────────────

  private validateManagedTarget(
    scopeRaw: VariableScope,
    scopeIdRaw: string,
    name: string,
  ): { scope: VariableScope; scopeId: string; name: ManagedSecretName } {
    const scope = this.normalizeScope(scopeRaw);
    const scopeId = typeof scopeIdRaw === "string" ? scopeIdRaw : "";
    if (name === MANAGED_PROVIDER_KEY_NAME && scope === "platform" && scopeId === "") {
      return { scope, scopeId, name };
    }
    if (name === MANAGED_ATTACH_KEY_NAME && scope === "team" && scopeId !== "") {
      return { scope, scopeId, name };
    }
    throw new HttpError(400, "invalid managed variable target", "invalid_request");
  }

  /**
   * Internal managed-secret write (bypasses the user reserved-name check only). Enforces the
   * same security rules as a secret write: usable active ring (no install mismatch/KCV
   * failure), Docker isolation, active KEK not process-exposed, size limits, `kind='secret'`,
   * `inject_for=[]` (never selected for store injection), normal envelope crypto/AD with a
   * fresh DEK, and version increment on rewrite (the row id is preserved). Deliberately emits
   * no `variable.create`/`variable.replace` audit here: callers audit the one-shot migration
   * completion (`variable.migrate.*`) or the existing `turn-config.update`; no value,
   * ciphertext or DEK is ever returned or logged.
   */
  writeManagedSecret(input: WriteManagedSecretInput): WriteManagedSecretResult {
    this.retryPendingCheckpoint();
    const { scope, scopeId, name } = this.validateManagedTarget(input.scope, input.scopeId, input.name);
    const actor = input.actor ?? "system";
    const block = this.managedSecretBlockReason();
    if (block === "isolation_not_docker") {
      throw new HttpError(409, "secrets require Docker isolation", "secrets_require_docker");
    }
    if (block === "kek_rotation_required") {
      throw new HttpError(
        409,
        "active KEK version was exposed in process mode; rotate before storing secrets",
        "kek_rotation_required",
      );
    }
    if (block !== null) {
      throw new HttpError(503, "variables_sealed", "variables_sealed");
    }
    const value = input.value;
    if (typeof value !== "string" || value.length === 0) {
      throw new HttpError(400, "managed secret value must be a non-empty string", "invalid_request");
    }
    const valueBytes = Buffer.byteLength(value, "utf8");
    if (valueBytes > MAX_VALUE_BYTES) {
      throw new HttpError(400, "variable value must be at most 4 KiB of UTF-8", "size");
    }
    if (value.includes("\0")) {
      throw new HttpError(400, "variable value must not contain a NUL byte", "invalid_request");
    }

    const { ring, kek, active } = this.requireWritableRing();
    const existing = this.getRowByName(scope, scopeId, name);
    const id = existing?.id ?? randomUUID();
    const version = existing ? existing.version + 1 : 1;
    const now = new Date().toISOString();
    const enc: EncryptedValue = encryptValue(
      {
        kek,
        installId: ring.installId,
        id,
        scope,
        scopeId,
        name,
        kind: "secret",
        version,
        kekVersion: active,
      },
      value,
    );

    let changedForCheckpoint = false;
    const tx = this.db.transaction(() => {
      if (existing) {
        if (existing.kind !== "secret") {
          this.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(existing.id);
          changedForCheckpoint = true;
        }
        const changes = Number(
          this.db
            .query(
              `UPDATE variables SET kind = 'secret', ciphertext = ?, nonce = ?, wrapped_dek = ?, wrap_nonce = ?,
                 kek_version = ?, value_bytes = ?, inject_for = '[]', version = ?, updated_at = ?, updated_by = ?
               WHERE id = ? AND version = ?`,
            )
            .run(
              enc.ciphertext,
              enc.nonce,
              enc.wrappedDek,
              enc.wrapNonce,
              active,
              enc.valueBytes,
              version,
              now,
              actor,
              existing.id,
              existing.version,
            ).changes,
        );
        if (changes === 0) throw new HttpError(409, "version mismatch", "version_mismatch");
      } else {
        this.db
          .query(
            `INSERT INTO variables
              (id, scope, scope_id, name, kind, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version,
               value_bytes, inject_for, description, version, created_at, updated_at, updated_by, last_injected_at)
             VALUES (?, ?, ?, ?, 'secret', ?, ?, ?, ?, ?, ?, '[]', NULL, ?, ?, ?, ?, NULL)`,
          )
          .run(
            id,
            scope,
            scopeId,
            name,
            enc.ciphertext,
            enc.nonce,
            enc.wrappedDek,
            enc.wrapNonce,
            active,
            enc.valueBytes,
            version,
            now,
            now,
            actor,
          );
      }
    });
    tx();
    if (changedForCheckpoint) this.maintainAfterRowChange();
    return {
      id,
      scope,
      scopeId,
      name,
      kind: "secret",
      version,
      injectFor: [],
      description: existing?.description ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      valueBytes: enc.valueBytes,
      action: existing ? "variable.replace" : "variable.create",
    };
  }

  /**
   * Internal managed-secret read: decrypts (AES-GCM + AD verification binds install id, row
   * id, scope, scope_id, name, kind and version) and returns metadata only on failure.
   */
  readManagedSecret(input: ReadManagedSecretInput): ManagedSecretReadResult {
    const { scope, scopeId, name } = this.validateManagedTarget(input.scope, input.scopeId, input.name);
    const row = this.getRowByName(scope, scopeId, name);
    if (!row) return { exists: false, ok: false };
    const dec = this.decryptRow(row, input.actor);
    if (!dec.ok) {
      return { exists: true, ok: false, reason: dec.reason ?? "auth_failed", version: row.version };
    }
    return { exists: true, ok: true, value: dec.value!, version: row.version };
  }

  hasManagedSecret(input: { scope: VariableScope; scopeId: string; name: string }): boolean {
    const { scope, scopeId, name } = this.validateManagedTarget(input.scope, input.scopeId, input.name);
    return this.getRowByName(scope, scopeId, name) !== null;
  }

  secretRowCount(): number {
    const row = this.db.query("SELECT COUNT(*) AS n FROM variables WHERE kind = 'secret'").get() as { n: number };
    return Number(row.n);
  }

  getStoredKcv(version: number): Buffer | null {
    const row = this.db.query("SELECT kcv FROM variable_keys WHERE kek_version = ?").get(version) as
      | { kcv: Uint8Array }
      | null;
    return row ? Buffer.from(row.kcv) : null;
  }

  private isAttachTenant(scope: VariableScope, scopeId: string, override?: boolean): boolean {
    if (override !== undefined) return override;
    if (scope !== "team") return false;
    const row = this.db.query("SELECT data FROM tenants WHERE tenant_id = ?").get(scopeId) as
      | { data: string }
      | null;
    if (!row) return false;
    try {
      const data = JSON.parse(row.data) as { kind?: string };
      return data.kind === "attached";
    } catch {
      return false;
    }
  }

  /**
   * List a scope for display: metadata for every row; plain values only when revealPlain.
   * Secrets never carry a value. Decrypt failures are audited and returned as sealed markers.
   */
  listScope(scope: VariableScope, scopeId: string, opts: VariableListOptions = {}): VariableListEntry[] {
    const rows = this.listRows(scope, scopeId);
    return rows.map((row) => {
      const entry: VariableListEntry = { ...toVariableMetadata(row) };
      if (row.kind === "secret") return entry;
      if (opts.revealPlain) {
        const dec = this.decryptRow(row, opts.actor);
        if (dec.ok) entry.value = dec.value;
        else {
          entry.sealed = true;
          if (dec.reason) entry.sealedReason = dec.reason;
        }
      } else if (this.isRowSealedMissingVersion(row)) {
        entry.sealed = true;
        entry.sealedReason = "missing_version";
      }
      return entry;
    });
  }

  /**
   * Effective set for a tenant: platform defaults, then team overrides, then (when principal
   * is supplied) personal overrides. Caller-kind filtering happens after precedence.
   */
  listEffectiveForTenant(tenantId: string, opts: EffectiveListOptions = {}): EffectiveVariable[] {
    const layers: VariableScope[] = ["platform", "team"];
    const includePersonal = opts.includePersonal ?? Boolean(opts.principal);
    if (includePersonal && opts.principal) layers.push("personal");

    const byName = new Map<string, StoredVariableRow[]>();
    for (const scope of layers) {
      const scopeId = scope === "platform" ? "" : scope === "team" ? tenantId : opts.principal!;
      for (const row of this.listRows(scope, scopeId)) {
        const list = byName.get(row.name) ?? [];
        list.push(row);
        byName.set(row.name, list);
      }
    }

    const out: EffectiveVariable[] = [];
    for (const [name, rows] of byName) {
      const effectiveRow = rows[rows.length - 1]!;
      if (opts.callerKind !== undefined) {
        if (opts.callerKind === "none") continue;
        if (!effectiveRow.injectFor.includes(opts.callerKind as InjectableCallerKind)) continue;
      }
      const item: EffectiveVariable = {
        ...toVariableMetadata(effectiveRow),
        source: effectiveRow.scope,
        overrides: rows.slice(0, -1).map((r) => ({
          id: r.id,
          scope: r.scope,
          scopeId: r.scopeId,
          version: r.version,
        })),
      };
      if (effectiveRow.kind !== "secret") {
        if (opts.revealPlain) {
          const dec = this.decryptRow(effectiveRow, opts.actor);
          if (dec.ok) item.value = dec.value;
          else {
            item.sealed = true;
            if (dec.reason) item.sealedReason = dec.reason;
          }
        } else if (this.isRowSealedMissingVersion(effectiveRow)) {
          item.sealed = true;
          item.sealedReason = "missing_version";
        }
      }
      out.push(item);
      void name;
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  getVariableStatus(): VariableStatusResult {
    const missing: Record<string, number> = {};
    const authFailed: Record<string, number> = {};
    for (const row of this.listAllRows()) {
      if (this.isRowSealedMissingVersion(row)) {
        const key = String(row.kekVersion);
        missing[key] = (missing[key] ?? 0) + 1;
        continue;
      }
      const result = this.tryDecrypt(row);
      if (!result.ok) {
        const key = String(row.kekVersion);
        if (result.reason === "missing_version") missing[key] = (missing[key] ?? 0) + 1;
        else authFailed[key] = (authFailed[key] ?? 0) + 1;
      }
    }
    const scrubRows = this.db
      .query(
        "SELECT tenant_id, runtime, sealed_at FROM variable_scrub_pending WHERE sealed_at IS NOT NULL ORDER BY tenant_id ASC, sealed_at ASC",
      )
      .all() as Array<{ tenant_id: string; runtime: string; sealed_at: string }>;
    const scrubList = scrubRows.map((r) => ({
      tenantId: r.tenant_id,
      runtime: r.runtime,
      sealedAt: r.sealed_at,
      tenant_id: r.tenant_id,
      sealed_at: r.sealed_at,
    }));
    return {
      sealed: { missing_version: missing, auth_failed: authFailed },
      missing_version: missing,
      auth_failed: authFailed,
      scrubSealedTeams: scrubList,
      processExposedVersions: [...this.exposedVersions],
      installMismatch: this.installMismatch,
    };
  }

  // ── KEK rotation: DEK rewrap (design §7) ─────────────────────────────────────

  private countRowsUnderKekVersion(version: number): number {
    const row = this.db
      .query(
        `SELECT (SELECT COUNT(*) FROM variables WHERE kek_version = ?) +
                (SELECT COUNT(*) FROM variable_history WHERE kek_version = ?) AS n`,
      )
      .get(version, version) as { n: number };
    return Number(row.n);
  }

  private remainingByNonActiveKekVersion(active: number): Record<string, number> {
    const rows = this.db
      .query(
        `SELECT v, COUNT(*) AS n FROM (
           SELECT kek_version AS v FROM variables WHERE kek_version != ?
           UNION ALL
           SELECT kek_version AS v FROM variable_history WHERE kek_version != ?
         ) GROUP BY v ORDER BY v`,
      )
      .all(active, active) as Array<{ v: number; n: number }>;
    const out: Record<string, number> = {};
    for (const r of rows) {
      const n = Number(r.n);
      if (n > 0) out[String(Number(r.v))] = n;
    }
    return out;
  }

  /**
   * Rewrap DEKs of rows and history entries under non-active KEK versions to the active
   * version. Ciphertext, value nonces, row versions and metadata stay byte-identical; only
   * wrapped_dek, wrap_nonce and kek_version change, each via compare-and-set
   * (`WHERE id/version/kek_version = read`) so a concurrent replace wins and is skipped.
   * Idempotent and resumable: rows under an unavailable/failed old KEK or failing unwrap
   * stay untouched and are reported in remainingByVersion. Never returns keys/values.
   */
  rewrapVariableKeys(opts: RewrapVariablesOptions | string = {}): RewrapVariablesResult {
    this.retryPendingCheckpoint();
    const options: RewrapVariablesOptions = typeof opts === "string" ? { actor: opts } : opts;
    const actor = options.actor ?? "system";

    if (!this.ring || this.activeVersion === null || !this.ring.keys.has(this.activeVersion)) {
      throw new HttpError(400, "no variable keyring is loaded", "no_keyring");
    }
    if (this.installMismatch || this.activeKcvMismatch || this.failedVersions.has(this.activeVersion)) {
      throw new HttpError(503, "variables_sealed", "variables_sealed");
    }
    const ring = this.ring;
    const active = this.activeVersion;
    const activeKek = ring.keys.get(active)!;
    const installId = ring.installId;
    const newWrapKey = deriveSubkeys(activeKek, installId).wrapKey;

    const oldVersionRows = this.db
      .query(
        `SELECT DISTINCT v FROM (
           SELECT kek_version AS v FROM variables WHERE kek_version != ?
           UNION
           SELECT kek_version AS v FROM variable_history WHERE kek_version != ?
         ) ORDER BY v`,
      )
      .all(active, active) as Array<{ v: number }>;
    const oldVersions = oldVersionRows.map((r) => Number(r.v));

    if (oldVersions.length === 0) {
      this.recordAudit(actor, "variables.rewrap.start", "variables", `from=${active} to=${active} remaining=0`);
      this.recordAudit(actor, "variables.rewrap.finish", "variables", `from=${active} to=${active} remaining=0`);
      return { activeVersion: active, rewrapped: 0, remainingByVersion: {} };
    }

    let rewrapped = 0;

    const rewrapOne = (
      kind: RewrapCasHookInfo["kind"],
      id: string,
      version: number,
      oldVersion: number,
      oldWrapKey: Buffer,
      wrappedDek: Uint8Array,
      wrapNonce: Uint8Array,
    ): void => {
      const oldWrapAd = dekAssociatedData({ installId, id, kekVersion: oldVersion });
      let dek: Buffer;
      try {
        dek = unwrapDek({
          wrappedDek: Buffer.from(wrappedDek),
          wrapNonce: Buffer.from(wrapNonce),
          wrapKey: oldWrapKey,
          ad: oldWrapAd,
        });
      } catch {
        // Old key unavailable or wrap authentication failed: leave the row untouched.
        return;
      }
      let rewrappedDek: { wrappedDek: Buffer; wrapNonce: Buffer };
      try {
        const newWrapAd = dekAssociatedData({ installId, id, kekVersion: active });
        rewrappedDek = wrapDek(dek, newWrapKey, newWrapAd);
      } catch {
        return;
      }
      options.onBeforeCas?.({
        kind,
        table: kind === "variable" ? "variables" : "variable_history",
        id,
        version,
        kekVersion: oldVersion,
      });
      if (kind === "variable") {
        const changes = Number(
          this.db
            .query(
              `UPDATE variables SET wrapped_dek = ?, wrap_nonce = ?, kek_version = ?
               WHERE id = ? AND version = ? AND kek_version = ?`,
            )
            .run(rewrappedDek.wrappedDek, rewrappedDek.wrapNonce, active, id, version, oldVersion).changes,
        );
        if (changes > 0) rewrapped += 1;
      } else {
        const changes = Number(
          this.db
            .query(
              `UPDATE variable_history SET wrapped_dek = ?, wrap_nonce = ?, kek_version = ?
               WHERE variable_id = ? AND version = ? AND kek_version = ?`,
            )
            .run(rewrappedDek.wrappedDek, rewrappedDek.wrapNonce, active, id, version, oldVersion).changes,
        );
        if (changes > 0) rewrapped += 1;
      }
    };

    for (const oldVersion of oldVersions) {
      const before = this.countRowsUnderKekVersion(oldVersion);
      this.recordAudit(
        actor,
        "variables.rewrap.start",
        "variables",
        `from=${oldVersion} to=${active} remaining=${before}`,
      );
      const oldKek = ring.keys.get(oldVersion);
      if (oldKek && !this.failedVersions.has(oldVersion)) {
        const oldWrapKey = deriveSubkeys(oldKek, installId).wrapKey;
        const variableRows = this.db
          .query("SELECT id, version, wrapped_dek, wrap_nonce FROM variables WHERE kek_version = ? ORDER BY id")
          .all(oldVersion) as Array<{
          id: string;
          version: number;
          wrapped_dek: Uint8Array;
          wrap_nonce: Uint8Array;
        }>;
        for (const row of variableRows) {
          rewrapOne(
            "variable",
            row.id,
            Number(row.version),
            oldVersion,
            oldWrapKey,
            row.wrapped_dek,
            row.wrap_nonce,
          );
        }
        const historyRows = this.db
          .query(
            "SELECT variable_id, version, wrapped_dek, wrap_nonce FROM variable_history WHERE kek_version = ? ORDER BY variable_id, version",
          )
          .all(oldVersion) as Array<{
          variable_id: string;
          version: number;
          wrapped_dek: Uint8Array;
          wrap_nonce: Uint8Array;
        }>;
        for (const row of historyRows) {
          rewrapOne(
            "history",
            row.variable_id,
            Number(row.version),
            oldVersion,
            oldWrapKey,
            row.wrapped_dek,
            row.wrap_nonce,
          );
        }
      }
      const after = this.countRowsUnderKekVersion(oldVersion);
      this.recordAudit(
        actor,
        "variables.rewrap.finish",
        "variables",
        `from=${oldVersion} to=${active} remaining=${after}`,
      );
    }

    return {
      activeVersion: active,
      rewrapped,
      remainingByVersion: this.remainingByNonActiveKekVersion(active),
    };
  }

  // ── Write path ────────────────────────────────────────────────────────────────

  private normalizeScope(scope: VariableScope): VariableScope {
    if (scope !== "platform" && scope !== "team" && scope !== "personal") {
      throw new HttpError(400, "invalid variable scope");
    }
    return scope;
  }

  private validateDescription(description: string | null | undefined): string | null {
    if (description === undefined || description === null) return null;
    if (typeof description !== "string") {
      throw new WriteRefused("size", 400, "description must be a string", "size");
    }
    if ([...description].length > MAX_DESCRIPTION_CHARS) {
      throw new WriteRefused("size", 400, "description must be at most 200 characters", "size");
    }
    return description;
  }

  private normalizeInjectForInput(raw: string[] | undefined, kind: VariableKind): InjectableCallerKind[] {
    if (raw === undefined) return [...DEFAULT_INJECT_FOR[kind]];
    if (!Array.isArray(raw)) throw new WriteRefused("format", 400, "injectFor must be an array", "format");
    const out: InjectableCallerKind[] = [];
    for (const item of raw) {
      if (item === "session" || item === "admin" || item === "bearer" || item === "attach") {
        if (!out.includes(item)) out.push(item);
      } else {
        throw new WriteRefused("format", 400, "injectFor contains an invalid caller kind", "format");
      }
    }
    return out;
  }

  private preflightWrite(
    input: WriteVariableInput,
    opts: { expectedVersion?: number; skipVersionCheck?: boolean; skipCountCheck?: boolean } = {},
  ): PreparedWrite {
    const scope = this.normalizeScope(input.scope);
    const scopeId = typeof input.scopeId === "string" ? input.scopeId : "";
    const rawName = typeof input.name === "string" ? input.name : "";
    const nameCheck = validateEnvName(rawName);
    if (!nameCheck.ok) {
      throw new WriteRefused(
        nameCheck.reason,
        400,
        nameCheck.reason === "reserved"
          ? "variable name is reserved"
          : "variable name must match ^[A-Z_][A-Z0-9_]{0,63}$",
        nameCheck.reason,
      );
    }
    const name = rawName;
    const existing = this.getRowByName(scope, scopeId, name);
    const actor = input.actor ?? "system";

    // Install mismatch seals every write (all kinds).
    if (this.installMismatch) {
      throw new HttpError(503, "variables_sealed", "variables_sealed");
    }

    // Resolve value (required on create; may be omitted on same-scope replace).
    let value = input.value;
    if (value !== undefined && typeof value !== "string") {
      throw new WriteRefused("format", 400, "variable value must be a string", "format");
    }
    if (value === undefined) {
      if (!existing) {
        throw new WriteRefused("format", 400, "variable value is required on create", "format");
      }
      if (existing.kind === "secret" && input.kind === "plain") {
        throw new WriteRefused(
          "forbidden",
          400,
          "changing a secret to plain requires re-entering the value",
          "kind_change_requires_value",
        );
      }
      const dec = this.tryDecrypt(existing);
      if (!dec.ok) throw new WriteRefused("forbidden", 503, "variables_sealed", "variables_sealed");
      value = dec.value!;
    }
    const valueBytes = Buffer.byteLength(value, "utf8");
    if (valueBytes > MAX_VALUE_BYTES) {
      throw new WriteRefused("size", 400, "variable value must be at most 4 KiB of UTF-8", "size");
    }
    if (value.includes("\0")) {
      throw new WriteRefused("format", 400, "variable value must not contain a NUL byte", "format");
    }

    let description: string | null;
    if (input.description === undefined) {
      description = existing ? existing.description : null;
    } else if (input.description === null) {
      description = null;
    } else {
      try {
        description = this.validateDescription(input.description);
      } catch (err) {
        if (err instanceof WriteRefused) throw err;
        throw new WriteRefused("size", 400, "invalid description", "description_too_long");
      }
    }

    if (input.kind !== undefined && input.kind !== "plain" && input.kind !== "secret") {
      throw new WriteRefused("format", 400, "kind must be plain or secret", "format");
    }
    const classification = classifyVariable(name, value);
    const kind: VariableKind =
      input.kind !== undefined ? input.kind : existing ? existing.kind : classification.kind;
    const classificationOverridden = kind !== classification.kind;

    if (!existing && !opts.skipCountCheck) {
      if (this.countRows(scope, scopeId) >= MAX_ROWS_PER_SCOPE) {
        throw new WriteRefused(
          "count",
          400,
          `a scope holds at most ${MAX_ROWS_PER_SCOPE} variables`,
          "count",
        );
      }
    }

    if (!opts.skipVersionCheck) {
      const expected = opts.expectedVersion ?? input.expectedVersion ?? 0;
      if (!existing) {
        if (expected !== 0) throw new HttpError(409, "version mismatch", "version_mismatch");
      } else if (expected !== existing.version) {
        throw new HttpError(409, "version mismatch", "version_mismatch");
      }
    }

    const kindChangedForInject = existing ? existing.kind !== kind : true;
    let injectFor: InjectableCallerKind[];
    if (input.injectFor !== undefined) {
      injectFor = this.normalizeInjectForInput(input.injectFor, kind);
    } else if (existing && !kindChangedForInject) {
      injectFor = [...existing.injectFor];
    } else {
      injectFor = [...DEFAULT_INJECT_FOR[kind]];
    }

    if (kind === "secret") {
      if (injectFor.includes("attach")) {
        throw new WriteRefused(
          "secrets_unsupported_for_attach",
          409,
          "secret variables cannot be exposed to attach turns",
          "secrets_unsupported_for_attach",
        );
      }
      if (this.isAttachTenant(scope, scopeId, input.isAttachTenant)) {
        throw new WriteRefused(
          "secrets_unsupported_for_attach",
          409,
          "secret variables are unsupported on attach tenants",
          "secrets_unsupported_for_attach",
        );
      }
      if (this.isolation === "process") {
        throw new WriteRefused(
          "secrets_require_docker",
          409,
          "secrets require Docker isolation",
          "secrets_require_docker",
        );
      }
      if (this.isActiveVersionExposed()) {
        throw new WriteRefused(
          "kek_rotation_required",
          409,
          "active KEK version was exposed in process mode; rotate before storing secrets",
          "kek_rotation_required",
        );
      }
    }

    const warnings: string[] = [];
    let shortSecretWarning: string | undefined;
    if (kind === "secret" && valueBytes < 8) {
      shortSecretWarning =
        "Secret values under 8 bytes cannot be redacted from output; use a longer value for redaction protection.";
      warnings.push(shortSecretWarning);
    }

    return {
      scope,
      scopeId,
      name,
      existing,
      id: existing?.id ?? randomUUID(),
      kind,
      value,
      injectFor,
      description,
      version: existing ? existing.version + 1 : 1,
      classification,
      classificationOverridden,
      warnings,
      shortSecretWarning,
      actor,
    };
  }

  private applyPreparedWrite(p: PreparedWrite): AppliedWrite {
    const { ring, kek, active } = this.requireWritableRing();
    const now = new Date().toISOString();
    const enc: EncryptedValue = encryptValue(
      {
        kek,
        installId: ring.installId,
        id: p.id,
        scope: p.scope,
        scopeId: p.scopeId,
        name: p.name,
        kind: p.kind,
        version: p.version,
        kekVersion: active,
      },
      p.value,
    );

    let changedForCheckpoint = false;
    const existing = p.existing;

    // History: plain rows keep the last 10 plaintext versions re-encrypted under fresh DEKs.
    if (existing && existing.kind === "plain") {
      if (p.kind === "secret") {
        const deleted = Number(
          this.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(existing.id).changes,
        );
        changedForCheckpoint = deleted > 0 || true; // kind change to secret always checkpoints
      } else {
        const old = this.tryDecrypt(existing);
        if (old.ok) {
          const hist = encryptHistoryValue(
            {
              kek,
              installId: ring.installId,
              id: existing.id,
              version: existing.version,
              kekVersion: active,
            },
            old.value!,
          );
          this.db
            .query(
              `INSERT OR REPLACE INTO variable_history
                (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              existing.id,
              existing.version,
              hist.ciphertext,
              hist.nonce,
              hist.wrappedDek,
              hist.wrapNonce,
              hist.kekVersion,
              hist.valueBytes,
              existing.updatedAt,
              existing.updatedBy,
            );
          const pruned = Number(
            this.db
              .query(
                `DELETE FROM variable_history WHERE variable_id = ? AND version NOT IN (
                   SELECT version FROM variable_history WHERE variable_id = ? ORDER BY version DESC LIMIT ${MAX_HISTORY_VERSIONS}
                 )`,
              )
              .run(existing.id, existing.id).changes,
          );
          if (pruned > 0) changedForCheckpoint = true;
        }
      }
    } else if (existing && existing.kind !== p.kind) {
      // secret -> plain: no secret history is retained; kind change still checkpoints.
      changedForCheckpoint = true;
    }

    if (existing) {
      this.db
        .query(
          `UPDATE variables SET kind = ?, ciphertext = ?, nonce = ?, wrapped_dek = ?, wrap_nonce = ?,
             kek_version = ?, value_bytes = ?, inject_for = ?, description = ?, version = ?,
             updated_at = ?, updated_by = ?
           WHERE id = ?`,
        )
        .run(
          p.kind,
          enc.ciphertext,
          enc.nonce,
          enc.wrappedDek,
          enc.wrapNonce,
          active,
          enc.valueBytes,
          JSON.stringify(p.injectFor),
          p.description,
          p.version,
          now,
          p.actor,
          p.id,
        );
    } else {
      this.db
        .query(
          `INSERT INTO variables
            (id, scope, scope_id, name, kind, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version,
             value_bytes, inject_for, description, version, created_at, updated_at, updated_by, last_injected_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          p.id,
          p.scope,
          p.scopeId,
          p.name,
          p.kind,
          enc.ciphertext,
          enc.nonce,
          enc.wrappedDek,
          enc.wrapNonce,
          active,
          enc.valueBytes,
          JSON.stringify(p.injectFor),
          p.description,
          p.version,
          now,
          now,
          p.actor,
        );
    }

    const action: WriteVariableResult["action"] = !existing
      ? "variable.create"
      : existing.kind !== p.kind
        ? "variable.kind.change"
        : "variable.replace";

    const result: WriteVariableResult = {
      id: p.id,
      scope: p.scope,
      scopeId: p.scopeId,
      name: p.name,
      kind: p.kind,
      version: p.version,
      injectFor: [...p.injectFor],
      description: p.description,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      valueBytes: enc.valueBytes,
      ...(p.kind === "secret" ? { sizeBucket: valueSizeBucket(enc.valueBytes) } : {}),
      classification: p.classification,
      classificationOverridden: p.classificationOverridden,
      warnings: [...p.warnings],
      ...(p.shortSecretWarning ? { shortSecretWarning: p.shortSecretWarning, warning: p.shortSecretWarning } : {}),
      action,
    };
    return { result, existing, changedForCheckpoint };
  }

  private applyWriteTx(
    input: WriteVariableInput,
    opts: { expectedVersion?: number; skipVersionCheck?: boolean; skipCountCheck?: boolean } = {},
  ): AppliedWrite {
    const prepared = this.preflightWrite(input, opts);
    return this.applyPreparedWrite(prepared);
  }

  writeVariable(input: WriteVariableInput): WriteVariableResult {
    this.retryPendingCheckpoint();
    let applied: AppliedWrite;
    try {
      const tx = this.db.transaction(() => this.applyWriteTx(input, { expectedVersion: input.expectedVersion ?? 0 }));
      applied = tx();
    } catch (err) {
      if (err instanceof WriteRefused) {
        const name = auditSafeEnvName(input.name);
        this.recordAudit(
          input.actor ?? "system",
          "variable.write.refused",
          `${input.scope}:${input.scopeId}`,
          `name=${name} reason=${err.reason}`,
        );
        throw new HttpError(err.status, err.message, err.code);
      }
      throw err;
    }
    this.recordAudit(
      input.actor ?? "system",
      applied.result.action,
      `${applied.result.scope}:${applied.result.scopeId}`,
      `name=${applied.result.name} version=${applied.result.version}`,
    );
    if (applied.changedForCheckpoint) this.maintainAfterRowChange();
    return applied.result;
  }

  deleteVariable(input: DeleteVariableInput): { name: string; version: number; deleted: boolean } {
    this.retryPendingCheckpoint();
    const scope = this.normalizeScope(input.scope);
    const expected = input.expectedVersion ?? input.version;
    const existing = this.getRowByName(scope, input.scopeId, input.name);
    if (!existing) throw new HttpError(404, "variable not found", "not_found");
    if (isManagedSecretName(existing.name)) {
      // Reserved managed rows are internal (optional migration targets); the user delete
      // path cannot remove them (purge-sealed is the admin recovery path).
      throw new HttpError(400, "variable name is reserved", "reserved");
    }
    if (expected !== undefined && expected !== existing.version) {
      throw new HttpError(409, "version mismatch", "version_mismatch");
    }
    const tx = this.db.transaction(() => {
      this.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(existing.id);
      const changes = Number(
        this.db.query("DELETE FROM variables WHERE id = ? AND version = ?").run(existing.id, existing.version).changes,
      );
      return changes;
    });
    const changes = tx();
    if (changes === 0) throw new HttpError(409, "version mismatch", "version_mismatch");
    this.recordAudit(
      input.actor ?? "system",
      "variable.delete",
      `${scope}:${input.scopeId}`,
      `name=${existing.name} version=${existing.version}`,
    );
    this.maintainAfterRowChange();
    return { name: existing.name, version: existing.version, deleted: true };
  }

  // ── History / rollback (design §2 history, §5 UI/API) ─────────────────────────

  /**
   * Metadata-only history for a row: rollbackable previous versions of plain rows, newest
   * first. Secrets keep no history (always an empty list). Missing rows return 404. Never
   * decrypts or returns values/ciphertext.
   */
  listVariableHistory(input: { scope: VariableScope; scopeId: string; name: string }): VariableHistoryListing {
    const scope = this.normalizeScope(input.scope);
    const row = this.getRowByName(scope, input.scopeId, input.name);
    if (!row) throw new HttpError(404, "variable not found", "not_found");
    if (row.kind === "secret") {
      return { name: row.name, kind: row.kind, currentVersion: row.version, createdAt: row.createdAt, entries: [] };
    }
    const rows = this.db
      .query(
        "SELECT version, created_at, created_by FROM variable_history WHERE variable_id = ? ORDER BY version DESC",
      )
      .all(row.id) as Array<{ version: number; created_at: string; created_by: string | null }>;
    return {
      name: row.name,
      kind: row.kind,
      currentVersion: row.version,
      createdAt: row.createdAt,
      entries: rows.map((r) => ({
        version: Number(r.version),
        createdAt: r.created_at,
        createdBy: r.created_by ?? null,
      })),
    };
  }

  private kekUsableForDecrypt(kekVersion: number): boolean {
    if (!this.ring || this.installMismatch) return false;
    if (!this.ring.keys.has(kekVersion)) return false;
    if (this.failedVersions.has(kekVersion)) return false;
    return true;
  }

  private decryptHistoryEntryForRow(row: StoredVariableRow, entry: DbHistoryRow, actor: string): string {
    const kekVersion = Number(entry.kek_version);
    if (!this.kekUsableForDecrypt(kekVersion)) {
      this.recordDecryptFailure(row, "missing_version", actor);
      throw new VariableSealedError("missing_version");
    }
    const kek = this.ring!.keys.get(kekVersion)!;
    try {
      return decryptHistoryValue({
        kek,
        installId: this.ring!.installId,
        id: row.id,
        version: Number(entry.version),
        kekVersion,
        ciphertext: Buffer.from(entry.ciphertext),
        nonce: Buffer.from(entry.nonce),
        wrappedDek: Buffer.from(entry.wrapped_dek),
        wrapNonce: Buffer.from(entry.wrap_nonce),
      });
    } catch {
      this.recordDecryptFailure(row, "auth_failed", actor);
      throw new VariableSealedError("auth_failed");
    }
  }

  /**
   * Roll a plain row back to a previous history version. The history value is decrypted under
   * its own KEK version and history AD, then re-encrypted under a fresh DEK, fresh nonce and
   * the active KEK with the live value AD of a NEW live version (current + 1). The current live
   * plain value is recorded into history at the current version before the update. Old
   * ciphertext/wrapped DEKs are never copied. Secrets are refused (they keep no history).
   */
  rollbackVariable(input: RollbackVariableInput): RollbackVariableResult {
    this.retryPendingCheckpoint();
    const scope = this.normalizeScope(input.scope);
    const scopeId = typeof input.scopeId === "string" ? input.scopeId : "";
    const name = typeof input.name === "string" ? input.name : "";
    const actor = input.actor ?? "system";
    if (!Number.isInteger(input.version) || input.version < 0) {
      throw new HttpError(400, "version must be a non-negative integer", "invalid_request");
    }
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) {
      throw new HttpError(400, "expectedVersion must be a non-negative integer", "invalid_request");
    }

    let changedForCheckpoint = false;

    const tx = this.db.transaction((): RollbackVariableResult => {
      const existing = this.getRowByName(scope, scopeId, name);
      if (!existing) throw new HttpError(404, "variable not found", "not_found");
      if (existing.kind !== "plain") {
        this.recordAudit(
          actor,
          "variable.write.refused",
          `${scope}:${scopeId}`,
          `name=${auditSafeEnvName(name)} reason=rollback_plain_only`,
        );
        throw new HttpError(409, "secret variables keep no history and cannot be rolled back", "rollback_plain_only");
      }
      if (existing.version !== input.expectedVersion) {
        throw new HttpError(409, "version mismatch", "version_mismatch");
      }
      if (input.version >= existing.version) {
        throw new HttpError(404, "history version not found", "history_version_not_found");
      }
      const hist = this.db
        .query(
          `SELECT version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by
           FROM variable_history WHERE variable_id = ? AND version = ?`,
        )
        .get(existing.id, input.version) as DbHistoryRow | null;
      if (!hist) throw new HttpError(404, "history version not found", "history_version_not_found");

      // Active writable ring is required for the new encryptions; never fall back.
      const { ring, kek, active } = this.requireWritableRing();

      const restoredValue = this.decryptHistoryEntryForRow(existing, hist, actor);
      const liveDec = this.tryDecrypt(existing);
      if (!liveDec.ok) {
        const reason = liveDec.reason ?? "auth_failed";
        this.recordDecryptFailure(existing, reason, actor);
        throw new VariableSealedError(reason);
      }
      const currentValue = liveDec.value!;

      const now = new Date().toISOString();
      const newVersion = existing.version + 1;
      const liveEnc: EncryptedValue = encryptValue(
        {
          kek,
          installId: ring.installId,
          id: existing.id,
          scope: existing.scope,
          scopeId: existing.scopeId,
          name: existing.name,
          kind: "plain",
          version: newVersion,
          kekVersion: active,
        },
        restoredValue,
      );
      const histEnc: EncryptedValue = encryptHistoryValue(
        {
          kek,
          installId: ring.installId,
          id: existing.id,
          version: existing.version,
          kekVersion: active,
        },
        currentValue,
      );

      // Record the previous live value at the current version under its own fresh DEK; the
      // target history version stays intact (target < current, so this never overwrites it).
      this.db
        .query(
          `INSERT OR REPLACE INTO variable_history
            (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          existing.id,
          existing.version,
          histEnc.ciphertext,
          histEnc.nonce,
          histEnc.wrappedDek,
          histEnc.wrapNonce,
          histEnc.kekVersion,
          histEnc.valueBytes,
          existing.updatedAt,
          existing.updatedBy,
        );
      const pruned = Number(
        this.db
          .query(
            `DELETE FROM variable_history WHERE variable_id = ? AND version NOT IN (
               SELECT version FROM variable_history WHERE variable_id = ? ORDER BY version DESC LIMIT ${MAX_HISTORY_VERSIONS}
             )`,
          )
          .run(existing.id, existing.id).changes,
      );
      if (pruned > 0) changedForCheckpoint = true;

      const changes = Number(
        this.db
          .query(
            `UPDATE variables SET ciphertext = ?, nonce = ?, wrapped_dek = ?, wrap_nonce = ?,
               kek_version = ?, value_bytes = ?, version = ?, updated_at = ?, updated_by = ?
             WHERE id = ? AND version = ? AND kind = 'plain'`,
          )
          .run(
            liveEnc.ciphertext,
            liveEnc.nonce,
            liveEnc.wrappedDek,
            liveEnc.wrapNonce,
            active,
            liveEnc.valueBytes,
            newVersion,
            now,
            actor,
            existing.id,
            existing.version,
          ).changes,
      );
      if (changes === 0) throw new HttpError(409, "version mismatch", "version_mismatch");

      return {
        id: existing.id,
        scope: existing.scope,
        scopeId: existing.scopeId,
        name: existing.name,
        kind: "plain",
        version: newVersion,
        injectFor: [...existing.injectFor],
        description: existing.description,
        createdAt: existing.createdAt,
        updatedAt: now,
        valueBytes: liveEnc.valueBytes,
        action: "variable.replace",
        rolledBackTo: input.version,
      };
    });
    const finalized = tx();
    this.recordAudit(
      actor,
      "variable.replace",
      `${scope}:${scopeId}`,
      `name=${finalized.name} version=${finalized.version} rolledBackTo=${finalized.rolledBackTo}`,
    );
    if (changedForCheckpoint) this.maintainAfterRowChange();
    return finalized;
  }

  // ── Import / export ───────────────────────────────────────────────────────────

  private buildImportPlan(
    scope: VariableScope,
    scopeId: string,
    entries: ParsedEnvEntry[],
    opts: { isAttachTenant?: boolean } = {},
  ): {
    plan: Array<
      | { group: "added" | "changed" | "unchanged" | "replace"; entry: ParsedEnvEntry; existing: StoredVariableRow | null }
      | { group: "rejected"; entry?: ParsedEnvEntry; reason: string }
    >;
    parseErrorItems: ImportRejectedItem[];
  } {
    const plan: Array<
      | { group: "added" | "changed" | "unchanged" | "replace"; entry: ParsedEnvEntry; existing: StoredVariableRow | null }
      | { group: "rejected"; entry?: ParsedEnvEntry; reason: string }
    > = [];
    let addedCount = 0;
    for (const entry of entries) {
      const nameCheck = validateEnvName(entry.name);
      if (!nameCheck.ok) {
        plan.push({ group: "rejected", entry, reason: nameCheck.reason });
        continue;
      }
      const valueBytes = Buffer.byteLength(entry.value, "utf8");
      if (valueBytes > MAX_VALUE_BYTES) {
        plan.push({ group: "rejected", entry, reason: "size" });
        continue;
      }
      if (entry.value.includes("\0")) {
        plan.push({ group: "rejected", entry, reason: "format" });
        continue;
      }
      const existing = this.getRowByName(scope, scopeId, entry.name);
      const classification = classifyVariable(entry.name, entry.value);
      if (existing) {
        if (existing.kind === "plain" && classification.kind === "secret") {
          plan.push({ group: "rejected", entry, reason: "kind_change_requires_edit" });
          continue;
        }
        if (existing.kind === "secret") {
          // Secret values are never compared; any submitted value is a replace.
          try {
            this.preflightWrite(
              {
                scope,
                scopeId,
                name: entry.name,
                value: entry.value,
                kind: existing.kind,
                expectedVersion: existing.version,
                isAttachTenant: opts.isAttachTenant,
              },
              { skipVersionCheck: true, skipCountCheck: true },
            );
          } catch (err) {
            if (err instanceof WriteRefused) {
              plan.push({ group: "rejected", entry, reason: err.reason });
              continue;
            }
            throw err;
          }
          plan.push({ group: "replace", entry, existing });
          continue;
        }
        // existing plain, incoming classified plain: compare plaintext only.
        const dec = this.tryDecrypt(existing);
        if (dec.ok && dec.value === entry.value) {
          plan.push({ group: "unchanged", entry, existing });
        } else {
          try {
            this.preflightWrite(
              {
                scope,
                scopeId,
                name: entry.name,
                value: entry.value,
                kind: "plain",
                expectedVersion: existing.version,
                isAttachTenant: opts.isAttachTenant,
              },
              { skipVersionCheck: true, skipCountCheck: true },
            );
          } catch (err) {
            if (err instanceof WriteRefused) {
              plan.push({ group: "rejected", entry, reason: err.reason });
              continue;
            }
            throw err;
          }
          plan.push({ group: "changed", entry, existing });
        }
        continue;
      }
      // New row: enforce count limit and classification/secret policy.
      if (this.countRows(scope, scopeId) + addedCount >= MAX_ROWS_PER_SCOPE) {
        plan.push({ group: "rejected", entry, reason: "count" });
        continue;
      }
      try {
        this.preflightWrite(
          {
            scope,
            scopeId,
            name: entry.name,
            value: entry.value,
            kind: classification.kind,
            expectedVersion: 0,
            isAttachTenant: opts.isAttachTenant,
          },
          { skipVersionCheck: true, skipCountCheck: true },
        );
      } catch (err) {
        if (err instanceof WriteRefused) {
          plan.push({ group: "rejected", entry, reason: err.reason });
          continue;
        }
        throw err;
      }
      addedCount += 1;
      plan.push({ group: "added", entry, existing: null });
    }
    return { plan, parseErrorItems: [] };
  }

  private planToResult(
    plan: ReturnType<VariableStore["buildImportPlan"]>["plan"],
    parseErrors: ImportRejectedItem[],
    dryRun: boolean,
    applied: boolean,
  ): ImportVariablesResult {
    const result: ImportVariablesResult = {
      ok: parseErrors.length === 0,
      dryRun,
      applied,
      counts: {
        total: parseErrors.length,
        added: 0,
        changed: 0,
        unchanged: 0,
        replace: 0,
        rejected: parseErrors.length,
      },
      added: [],
      changed: [],
      unchanged: [],
      replace: [],
      rejected: [...parseErrors],
      errors: parseErrors.map((e) => ({
        ...(e.line !== undefined ? { line: e.line } : {}),
        ...(e.name !== undefined ? { name: e.name } : {}),
        reason: e.reason,
        ...(e.firstLine !== undefined ? { firstLine: e.firstLine } : {}),
        ...(e.lines !== undefined ? { lines: e.lines } : {}),
      })),
    };
    for (const item of plan) {
      if (item.group === "rejected") {
        result.rejected.push({
          ...(item.entry ? { name: item.entry.name, line: item.entry.line } : {}),
          reason: item.reason,
        });
        result.counts.rejected += 1;
        result.counts.total += 1;
        continue;
      }
      const entry = item.entry!;
      const existing = item.existing;
      const out: ImportItem = {
        name: entry.name,
        line: entry.line,
        version: existing ? existing.version : 0,
        expectedVersion: existing ? existing.version : 0,
      };
      result[item.group].push(out);
      result.counts[item.group] += 1;
      result.counts.total += 1;
    }
    return result;
  }

  private expectedVersionFor(
    expected: ImportVariablesInput["expectedVersions"],
    name: string,
  ): number | undefined {
    if (expected === undefined) return undefined;
    if (Array.isArray(expected)) {
      const found = expected.find((x) => x.name === name);
      return found?.expectedVersion;
    }
    if (Object.prototype.hasOwnProperty.call(expected, name)) return expected[name];
    return undefined;
  }

  importVariables(input: ImportVariablesInput): ImportVariablesResult {
    const scope = this.normalizeScope(input.scope);
    const scopeId = input.scopeId;
    const dryRun = input.dryRun !== false;
    const parsed = parseEnvFile(input.text);
    if (!parsed.ok) {
      const parseRejected: ImportRejectedItem[] = parsed.errors.map((e) => ({
        ...(e.name !== undefined ? { name: e.name } : {}),
        line: e.line,
        reason: e.reason,
        ...(e.firstLine !== undefined ? { firstLine: e.firstLine } : {}),
        ...(e.lines !== undefined ? { lines: e.lines } : {}),
      }));
      return this.planToResult([], parseRejected, dryRun, false);
    }

    if (dryRun) {
      const { plan } = this.buildImportPlan(scope, scopeId, parsed.entries, {
        isAttachTenant: input.isAttachTenant,
      });
      return this.planToResult(plan, [], true, false);
    }

    this.retryPendingCheckpoint();
    const actor = input.actor ?? "system";
    let appliedResult: ImportVariablesResult | undefined;
    const outcomes: AppliedWrite[] = [];

    const tx = this.db.transaction(() => {
      const { plan } = this.buildImportPlan(scope, scopeId, parsed.entries, {
        isAttachTenant: input.isAttachTenant,
      });
      if (input.expectedVersions === undefined) {
        throw new HttpError(400, "expectedVersions is required for every imported variable", "invalid_request");
      }
      // Every non-rejected plan row (added/changed/unchanged/replace) must carry its expected
      // version; missing coverage refuses the whole confirm before any write.
      for (const item of plan) {
        if (item.group === "rejected") continue;
        if (this.expectedVersionFor(input.expectedVersions, item.entry.name) === undefined) {
          throw new HttpError(400, "expectedVersions is required for every imported variable", "invalid_request");
        }
      }
      // Validate every supplied expectedVersion (including extra/unknown names) against
      // current state before writing anything; stale values return 409.
      const suppliedNames = new Set<string>();
      if (Array.isArray(input.expectedVersions)) {
        for (const item of input.expectedVersions) suppliedNames.add(item.name);
      } else {
        for (const k of Object.keys(input.expectedVersions)) suppliedNames.add(k);
      }
      for (const name of suppliedNames) {
        const exp = this.expectedVersionFor(input.expectedVersions, name);
        if (exp === undefined) continue;
        const existing = this.getRowByName(scope, scopeId, name);
        const current = existing ? existing.version : 0;
        if (current !== exp) throw new HttpError(409, "version mismatch", "version_mismatch");
      }

      for (const item of plan) {
        if (item.group === "added" || item.group === "changed" || item.group === "replace") {
          const existing = item.existing;
          const writeInput: WriteVariableInput = {
            scope,
            scopeId,
            name: item.entry.name,
            value: item.entry.value,
            kind: existing ? existing.kind : classifyVariable(item.entry.name, item.entry.value).kind,
            expectedVersion: existing ? existing.version : 0,
            actor,
            isAttachTenant: input.isAttachTenant,
          };
          const applied = this.applyWriteTx(writeInput, {
            expectedVersion: existing ? existing.version : 0,
          });
          outcomes.push(applied);
        }
      }
      appliedResult = this.planToResult(plan, [], false, false);
    });
    try {
      tx();
    } catch (err) {
      const detailName = auditSafeEnvName(parsed.entries[0]?.name);
      if (err instanceof WriteRefused) {
        this.recordAudit(actor, "variable.write.refused", `${scope}:${scopeId}`, `name=${detailName} reason=${err.reason}`);
        throw new HttpError(err.status, err.message, err.code);
      }
      throw err;
    }

    for (const outcome of outcomes) {
      this.recordAudit(
        actor,
        "variable.import",
        `${scope}:${scopeId}`,
        `name=${outcome.result.name} version=${outcome.result.version}`,
      );
    }
    if (outcomes.some((o) => o.changedForCheckpoint)) this.maintainAfterRowChange();
    const final = appliedResult ?? this.planToResult([], [], false, false);
    final.ok = true;
    final.applied = outcomes.length > 0;
    return final;
  }

  exportVariables(scope: VariableScope, scopeId: string, actor?: string): string {
    const rows = this.listRows(scope, scopeId);
    const exportRows: ExportVariableInput[] = [];
    for (const row of rows) {
      if (row.kind === "secret") {
        exportRows.push({ name: row.name, kind: "secret" });
      } else {
        const value = this.decryptRowForRead(row, actor);
        exportRows.push({ name: row.name, kind: "plain", value });
      }
    }
    const text = formatEnvExport(exportRows);
    this.recordAudit(actor ?? "system", "variable.export", `${scope}:${scopeId}`, `count=${rows.length}`);
    return text;
  }

  // ── Purge / lifecycle ─────────────────────────────────────────────────────────

  /**
   * Delete sealed rows (design §7): missing-version and auth-failed live rows plus their
   * history, and sealed history entries of surviving rows. Healthy rows stay. On install
   * mismatch, deletes all rows and history, adopts the ring's install id, resets
   * process_exposed_versions and replaces variable_keys KCV rows with the current ring's.
   * With no ring loaded every row is missing_version and is deleted (install id untouched).
   */
  purgeSealed(opts: PurgeSealedOptions | string = {}): PurgeSealedResult {
    this.retryPendingCheckpoint();
    const options: PurgeSealedOptions = typeof opts === "string" ? { actor: opts } : opts;
    const actor = options.actor ?? "system";

    if (this.installMismatch) {
      return this.purgeAllOnInstallMismatch(actor);
    }

    const rows = this.listAllRows();
    const sealedIds = new Set<string>();
    for (const row of rows) {
      if (!this.ring || this.isRowSealedMissingVersion(row)) {
        sealedIds.add(row.id);
        continue;
      }
      const dec = this.tryDecrypt(row);
      if (!dec.ok) sealedIds.add(row.id);
    }

    const sealedHistory: Array<{ id: string; version: number }> = [];
    const historyRows = this.db
      .query(
        `SELECT variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version
         FROM variable_history ORDER BY variable_id, version`,
      )
      .all() as Array<DbHistoryRow & { variable_id: string }>;
    for (const hist of historyRows) {
      if (sealedIds.has(hist.variable_id)) continue; // deleted with its live row
      const kekVersion = Number(hist.kek_version);
      let sealed = false;
      if (!this.ring || !this.ring.keys.has(kekVersion) || this.failedVersions.has(kekVersion)) {
        sealed = true;
      } else {
        const kek = this.ring.keys.get(kekVersion)!;
        try {
          decryptHistoryValue({
            kek,
            installId: this.ring.installId,
            id: hist.variable_id,
            version: Number(hist.version),
            kekVersion,
            ciphertext: Buffer.from(hist.ciphertext),
            nonce: Buffer.from(hist.nonce),
            wrappedDek: Buffer.from(hist.wrapped_dek),
            wrapNonce: Buffer.from(hist.wrap_nonce),
          });
        } catch {
          sealed = true;
        }
      }
      if (sealed) sealedHistory.push({ id: hist.variable_id, version: Number(hist.version) });
    }

    const tx = this.db.transaction(() => {
      let count = 0;
      let historyDeleted = 0;
      for (const id of sealedIds) {
        historyDeleted += Number(
          this.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(id).changes,
        );
        count += Number(this.db.query("DELETE FROM variables WHERE id = ?").run(id).changes);
      }
      for (const key of sealedHistory) {
        historyDeleted += Number(
          this.db
            .query("DELETE FROM variable_history WHERE variable_id = ? AND version = ?")
            .run(key.id, key.version).changes,
        );
      }
      return { count, historyDeleted };
    });
    const { count, historyDeleted } = tx();
    this.recordAudit(
      actor,
      "variables.purge_sealed",
      "variables",
      `count=${count} history=${historyDeleted} adopted=false`,
    );
    if (count > 0 || historyDeleted > 0) this.maintainAfterRowChange();
    return { count, historyDeleted, installAdopted: false };
  }

  private purgeAllOnInstallMismatch(actor: string): PurgeSealedResult {
    const ring = this.ring;
    let count = 0;
    let historyDeleted = 0;
    const tx = this.db.transaction(() => {
      historyDeleted = Number(this.db.query("DELETE FROM variable_history").run().changes);
      count = Number(this.db.query("DELETE FROM variables").run().changes);
      if (ring) {
        this.db
          .query("UPDATE variable_meta SET install_id = ?, process_exposed_versions = '[]' WHERE id = 1")
          .run(ring.installId.toString("base64"));
        this.db.query("DELETE FROM variable_keys").run();
        for (const [version, kek] of ring.keys) {
          const kcv = computeKcv(deriveSubkeys(kek, ring.installId).kcvKey, ring.installId);
          this.db.query("INSERT INTO variable_keys (kek_version, kcv) VALUES (?, ?)").run(version, kcv);
        }
      }
    });
    tx();
    let installAdopted = false;
    if (ring) {
      installAdopted = true;
      this.installMismatch = false;
      this.failedVersions.clear();
      this.activeKcvMismatch = false;
      this.exposedVersions = [];
      this.bootResult = {
        ...this.bootResult,
        installId: ring.installId.toString("base64"),
        installMismatch: false,
        failedVersions: [],
        activeKcvMismatch: false,
        exposedVersions: [],
      };
    }
    this.recordAudit(
      actor,
      "variables.purge_sealed",
      "variables",
      `count=${count} history=${historyDeleted} adopted=${installAdopted}`,
    );
    if (count > 0 || historyDeleted > 0 || installAdopted) this.maintainAfterRowChange();
    return { count, historyDeleted, installAdopted };
  }

  purgeScopeRows(scope: VariableScope, scopeId: string, actor: string): number {
    const rows = this.listRows(scope, scopeId);
    const ids = rows.map((r) => r.id);
    const tx = this.db.transaction(() => {
      let count = 0;
      for (const id of ids) {
        this.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(id);
        count += Number(
          this.db.query("DELETE FROM variables WHERE id = ? AND scope = ? AND scope_id = ?").run(id, scope, scopeId)
            .changes,
        );
      }
      return count;
    });
    const count = tx();
    this.recordAudit(actor, "variable.purge", `${scope}:${scopeId}`, `count=${count}`);
    if (count > 0) this.maintainAfterRowChange();
    return count;
  }

  /** Team removal: deletes the team's variable rows + history + scrub markers. */
  purgeTenant(tenantId: string, actor: string): number {
    const tx = this.db.transaction(() => {
      const ids = (
        this.db.query("SELECT id FROM variables WHERE scope = 'team' AND scope_id = ?").all(tenantId) as Array<{
          id: string;
        }>
      ).map((r) => r.id);
      for (const id of ids) {
        this.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(id);
      }
      const count = Number(
        this.db.query("DELETE FROM variables WHERE scope = 'team' AND scope_id = ?").run(tenantId).changes,
      );
      const scrub = Number(
        this.db.query("DELETE FROM variable_scrub_pending WHERE tenant_id = ?").run(tenantId).changes,
      );
      return { count, changed: count > 0 || scrub > 0 };
    });
    const { count, changed } = tx();
    this.recordAudit(actor, "variable.purge", `team:${tenantId}`, `count=${count}`);
    if (changed) this.maintainAfterRowChange();
    return count;
  }

  purgePersonal(principal: string, actor: string): number {
    return this.purgeScopeRows("personal", principal, actor);
  }

  updateLastInjectedAt(rowIds: string[], at: string = new Date().toISOString()): number {
    if (rowIds.length === 0) return 0;
    let n = 0;
    const tx = this.db.transaction(() => {
      for (const id of rowIds) {
        n += Number(this.db.query("UPDATE variables SET last_injected_at = ? WHERE id = ?").run(at, id).changes);
      }
    });
    tx();
    return n;
  }

  listScrubPending(): Array<{ tenantId: string; turnId: string; runtime: string; entries: string; createdAt: string; sealedAt: string | null }> {
    const rows = this.db
      .query("SELECT tenant_id, turn_id, runtime, entries, created_at, sealed_at FROM variable_scrub_pending ORDER BY tenant_id, turn_id")
      .all() as Array<{
      tenant_id: string;
      turn_id: string;
      runtime: string;
      entries: string;
      created_at: string;
      sealed_at: string | null;
    }>;
    return rows.map((r) => ({
      tenantId: r.tenant_id,
      turnId: r.turn_id,
      runtime: r.runtime,
      entries: r.entries,
      createdAt: r.created_at,
      sealedAt: r.sealed_at,
    }));
  }

  /**
   * Persist the crash-safety scrub marker before the child starts (design §3 item 10).
   * `entries` is JSON text of `<variable id>@<version>` pairs — it never holds a value.
   * `sealed_at` starts NULL; the transcript scrub stage (4B) clears or seals the row.
   */
  createScrubPendingMarker(input: {
    tenantId: string;
    turnId: string;
    runtime: string;
    entries: string | Array<{ id: string; version: number }>;
    createdAt?: string;
  }): void {
    const entries =
      typeof input.entries === "string"
        ? input.entries
        : JSON.stringify(input.entries.map((e) => `${e.id}@${e.version}`));
    this.db
      .query(
        "INSERT INTO variable_scrub_pending (tenant_id, turn_id, runtime, entries, created_at, sealed_at) VALUES (?, ?, ?, ?, ?, NULL)",
      )
      .run(input.tenantId, input.turnId, input.runtime, entries, input.createdAt ?? new Date().toISOString());
  }

  /** 4B hook: seal a pending marker after a failed scrub or a boot snapshot loss. */
  markScrubSealed(tenantId: string, turnId: string, sealedAt: string = new Date().toISOString()): number {
    return Number(
      this.db
        .query("UPDATE variable_scrub_pending SET sealed_at = ? WHERE tenant_id = ? AND turn_id = ?")
        .run(sealedAt, tenantId, turnId).changes,
    );
  }

  /** 4B hook: remove a pending marker after a successful transcript scrub. */
  clearScrubPending(tenantId: string, turnId: string): number {
    return Number(
      this.db
        .query("DELETE FROM variable_scrub_pending WHERE tenant_id = ? AND turn_id = ?")
        .run(tenantId, turnId).changes,
    );
  }

  /** Transcript purge completion: clear every scrub marker of the team (unseals it). */
  clearScrubPendingForTenant(tenantId: string): number {
    return Number(
      this.db.query("DELETE FROM variable_scrub_pending WHERE tenant_id = ?").run(tenantId).changes,
    );
  }

  // ── Checkpoint / vacuum (design §2 checkpoint rule) ───────────────────────────

  private tryCheckpoint(): boolean {
    for (let attempt = 0; attempt < CHECKPOINT_RETRIES; attempt++) {
      try {
        const row = this.db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy?: number } | null;
        if (row && Number(row.busy ?? 0) === 0) return true;
      } catch {
        /* busy/locked — retry below */
      }
      if (attempt < CHECKPOINT_RETRIES - 1) sleepSync(CHECKPOINT_RETRY_MS);
    }
    return false;
  }

  private maintainAfterRowChange(): void {
    const ok1 = this.tryCheckpoint();
    if (!ok1) {
      this.checkpointPending = true;
      this.recordAudit("system", "variables.checkpoint.busy", "variables", "db=registry");
      return;
    }
    try {
      this.db.exec("VACUUM");
    } catch {
      this.checkpointPending = true;
      this.recordAudit("system", "variables.checkpoint.busy", "variables", "db=registry");
      return;
    }
    const ok2 = this.tryCheckpoint();
    if (!ok2) {
      this.checkpointPending = true;
      this.recordAudit("system", "variables.checkpoint.busy", "variables", "db=registry");
      return;
    }
    this.checkpointPending = false;
  }

  private retryPendingCheckpoint(): void {
    if (!this.checkpointPending) return;
    this.maintainAfterRowChange();
  }

  /**
   * Checkpoint(TRUNCATE) + VACUUM the shared registry database. Used after a migration
   * removes plaintext credential material from the tenants table (secure_delete free-page
   * overwrite + WAL truncation + full rebuild) so no raw value survives in free pages or -wal.
   */
  compactRegistryStorage(): void {
    this.retryPendingCheckpoint();
    this.maintainAfterRowChange();
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* best effort */
    }
  }
}

/** Parse ring text strictly and open the store with optional boot initialization. */
export function openVariableStore(
  dataDir: string,
  opts: {
    audit?: AuditLog;
    ringText?: string | null;
    ringError?: string | null;
    ringSource?: "file" | "env" | null;
    variablesMode?: "off" | "store" | "inject";
    isolation?: "process" | "docker";
    processAck?: boolean;
  } = {},
): VariableStore {
  let ring: ParsedKeyring | null = null;
  let ringError = opts.ringError ?? null;
  if (opts.ringText !== undefined && opts.ringText !== null && ringError === null) {
    try {
      ring = parseKeyring(opts.ringText);
    } catch (err) {
      ringError = err instanceof Error ? err.message : "invalid keyring";
    }
  }
  return new VariableStore({
    dataDir,
    audit: opts.audit,
    ring,
    ringError,
    ringSource: opts.ringSource,
    variablesMode: opts.variablesMode,
    isolation: opts.isolation,
    processAck: opts.processAck,
  });
}
