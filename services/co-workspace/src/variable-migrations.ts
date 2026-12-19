/**
 * Optional one-shot migrations of legacy provider credentials into the encrypted variable
 * store (design 2026-12-19 co-workspace environment variables §8 Optional migrations, §10
 * stage 6):
 *   - `turn-config.json` `apiKey` -> reserved platform-managed secret `CO_WORKSPACE_LLM_API_KEY`;
 *     only non-secret overlay fields stay in the file.
 *   - per-row `TenantRecord.attachProviderKey` -> reserved team-managed secret
 *     `CO_WORKSPACE_ATTACH_LLM_API_KEY`; the old record field is cleared after a verified
 *     read-back.
 *
 * Both are one-shot, audited (`variable.migrate.provider_key` / `variable.migrate.attach_key`),
 * idempotent and resumable, and skipped entirely while the ring is absent/unusable or the
 * gateway is not under Docker isolation (secrets exist only under Docker isolation §4).
 * Audits carry the managed name and target only — never a key value or ciphertext.
 */

import { existsSync } from "node:fs";
import { turnOverridesPath, persistTurnOverrides, readTurnOverrides } from "./config";
import { HttpError } from "./http";
import type { GatewayState } from "./state";
import {
  MANAGED_ATTACH_KEY_NAME,
  MANAGED_PROVIDER_KEY_NAME,
  type ManagedSecretBlockReason,
} from "./variable-store";

export type VariableMigrationSkipReason = ManagedSecretBlockReason;

export interface VariableMigrationSummary {
  skipped: boolean;
  skipReason: VariableMigrationSkipReason | null;
  /** True when this call moved the provider key into the store and rewrote the file. */
  providerKeyMigrated: boolean;
  /** True when the provider migration was attempted and failed (file left untouched). */
  providerKeyFailed: boolean;
  /** Attach tenant keys cleared from records after verified store read-back in this call. */
  attachKeysMigrated: number;
  /** Attach tenant keys whose store write/verify failed (record field left untouched). */
  attachKeysFailed: number;
}

export interface RunVariableMigrationsOptions {
  actor?: string;
}

interface ManagedTarget {
  scope: "platform" | "team";
  scopeId: string;
  name: typeof MANAGED_PROVIDER_KEY_NAME | typeof MANAGED_ATTACH_KEY_NAME;
}

function readBackMatches(state: GatewayState, target: ManagedTarget, expected: string, actor: string): boolean {
  const verify = state.variables.readManagedSecret({ ...target, actor });
  return verify.exists && verify.ok && verify.value === expected;
}

/** Ensure the managed secret exists with `value`, reusing an identical round-tripped row
 * (crash-resume/idempotency: no needless rewrite). Verifies decryption read-back. */
function ensureManagedSecret(state: GatewayState, target: ManagedTarget, value: string, actor: string): void {
  const existing = state.variables.readManagedSecret({ ...target, actor });
  const needsWrite = !(existing.exists && existing.ok && existing.value === value);
  if (needsWrite) {
    state.variables.writeManagedSecret({ ...target, value, actor });
  }
  if (!readBackMatches(state, target, value, actor)) {
    throw new HttpError(503, "managed secret could not be verified", "variables_sealed");
  }
}

/**
 * Boot helper: apply the managed platform provider key to the live config when present and
 * decryptable. Called by createState after the store opens (managed secret overrides env,
 * as the turn-config overlay did before migration). Never logs or returns the value.
 */
export function loadManagedProviderKey(state: GatewayState): boolean {
  const res = state.variables.readManagedSecret({
    scope: "platform",
    scopeId: "",
    name: MANAGED_PROVIDER_KEY_NAME,
  });
  if (res.exists && res.ok && res.value !== undefined) {
    state.cfg.llmApiKey = res.value;
    return true;
  }
  return false;
}

/**
 * PUT /admin/turn-config managed write path: always writes a fresh row version under the
 * active KEK, verifies decryption read-back, and only returns when the stored value equals
 * the key. Throws the store's typed error (503 variables_sealed on install mismatch/KCV
 * failure, 409 secrets_require_docker / kek_rotation_required) before any file change.
 */
export function writeManagedProviderKeyVerified(state: GatewayState, value: string, actor: string): void {
  const target: ManagedTarget = {
    scope: "platform",
    scopeId: "",
    name: MANAGED_PROVIDER_KEY_NAME,
  };
  state.variables.writeManagedSecret({ ...target, value, actor });
  if (!readBackMatches(state, target, value, actor)) {
    throw new HttpError(503, "managed secret could not be verified", "variables_sealed");
  }
}

/**
 * Attach session creation managed write (stage 6 / review M1): writes the allocated pool
 * key into the team-managed secret and verifies decryption read-back; throws 503
 * variables_sealed before a plaintext registry field can be persisted. Callers emit the
 * one-shot `variable.migrate.attach_key` audit only after this returns.
 */
export function writeManagedAttachKeyVerified(
  state: GatewayState,
  tenantId: string,
  value: string,
  actor: string,
): void {
  const target: ManagedTarget = {
    scope: "team",
    scopeId: tenantId,
    name: MANAGED_ATTACH_KEY_NAME,
  };
  state.variables.writeManagedSecret({ ...target, value, actor });
  if (!readBackMatches(state, target, value, actor)) {
    throw new HttpError(503, "managed secret could not be verified", "variables_sealed");
  }
}

function migrateProviderKey(
  state: GatewayState,
  actor: string,
): { migrated: boolean; failed: boolean } {
  const dataDir = state.cfg.dataDir;
  if (!existsSync(turnOverridesPath(dataDir))) return { migrated: false, failed: false };
  const raw = readTurnOverrides(dataDir);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { migrated: false, failed: false };
  const rawKey = raw.apiKey;
  if (typeof rawKey !== "string" || rawKey.trim() === "") {
    // Already migrated (no apiKey in file) or nothing to move: no-op, no audit.
    return { migrated: false, failed: false };
  }
  const key = rawKey.trim();
  const target: ManagedTarget = {
    scope: "platform",
    scopeId: "",
    name: MANAGED_PROVIDER_KEY_NAME,
  };
  try {
    // Store write + verified read-back FIRST. The file still holds the legacy key until both
    // succeed, so an interruption here is resumable (rerun sees the matching row).
    ensureManagedSecret(state, target, key, actor);
    // Only non-secret fields remain in the file (atomic 0600 write via persistTurnOverrides).
    const { apiKey: _dropped, ...nonSecret } = raw;
    persistTurnOverrides(dataDir, nonSecret);
    // The managed value is now the live credential (same precedence the file key had).
    state.cfg.llmApiKey = key;
    state.audit.record(actor, "variable.migrate.provider_key", "platform:", `name=${MANAGED_PROVIDER_KEY_NAME}`);
    return { migrated: true, failed: false };
  } catch {
    // Leave the file untouched; no audit (completion-only). A seal/skip condition was
    // checked before the loop, so this is an unexpected store/IO failure.
    return { migrated: false, failed: true };
  }
}

function migrateAttachKeys(
  state: GatewayState,
  actor: string,
): { migrated: number; failed: number } {
  let migrated = 0;
  let failed = 0;
  for (const rec of state.registry.list()) {
    const oldKey = rec.attachProviderKey;
    if (typeof oldKey !== "string" || oldKey === "") continue;
    const target: ManagedTarget = {
      scope: "team",
      scopeId: rec.tenantId,
      name: MANAGED_ATTACH_KEY_NAME,
    };
    try {
      // Verified store round-trip before the record field is cleared; an interruption
      // before the clear resumes by matching the existing managed row (no duplicate audit).
      ensureManagedSecret(state, target, oldKey, actor);
      const latest = state.registry.get(rec.tenantId) ?? rec;
      delete latest.attachProviderKey;
      state.registry.upsert(latest);
      state.audit.record(
        actor,
        "variable.migrate.attach_key",
        `team:${rec.tenantId}`,
        `name=${MANAGED_ATTACH_KEY_NAME}`,
      );
      migrated += 1;
    } catch {
      // Store write/verify failed: leave the record field untouched (retry next boot).
      failed += 1;
    }
  }
  if (migrated > 0) {
    // The legacy attach key lived as plaintext in tenants.data (same registry.db file):
    // checkpoint + VACUUM removes the old copy from WAL/free pages as well as the row.
    state.variables.compactRegistryStorage();
  }
  return { migrated, failed };
}

/**
 * Run both optional migrations. Skips entirely (no writes, no audits) when the ring is
 * absent/unusable, the active KEK version is process-exposed, or isolation is not Docker.
 * Safe to call at boot and from tests; rerunning after completion is a no-op.
 */
export function runOptionalVariableMigrations(
  state: GatewayState,
  opts: RunVariableMigrationsOptions = {},
): VariableMigrationSummary {
  const actor = opts.actor ?? "system";
  const skipReason = state.variables.managedSecretBlockReason();
  if (skipReason !== null) {
    return {
      skipped: true,
      skipReason,
      providerKeyMigrated: false,
      providerKeyFailed: false,
      attachKeysMigrated: 0,
      attachKeysFailed: 0,
    };
  }
  const provider = migrateProviderKey(state, actor);
  const attach = migrateAttachKeys(state, actor);
  return {
    skipped: false,
    skipReason: null,
    providerKeyMigrated: provider.migrated,
    providerKeyFailed: provider.failed,
    attachKeysMigrated: attach.migrated,
    attachKeysFailed: attach.failed,
  };
}
