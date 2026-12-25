// @version 1.0.0
// Training scenario seed-audit attribution context (ADR-0238, design
// 2026-12-19-training-demo-scenarios-design §6.2).
//
// Seeded gate/committee/waiver/checklist acts keep their labeled fixture actor
// columns on the rows themselves, while the audit entries they emit are
// attributed to the applying admin with a `training.seed.<original action>`
// action and a `<run_id>:<original target>` target. The default (no context)
// is byte-for-byte the legacy appendAudit behaviour so existing demo seeds and
// tests are unchanged.
import { AsyncLocalStorage } from "node:async_hooks";

export interface SeedAuditContext {
  /** Real applying admin user_id recorded as audit_log.actor_user_id. */
  actor: string;
  /** Prefix prepended to the original audit action (e.g. `training.seed.`). */
  actionPrefix: string;
  /** Prefix prepended to the original audit target (e.g. `<run_id>:`). */
  targetPrefix: string;
}

const storage = new AsyncLocalStorage<SeedAuditContext>();

export function getSeedAuditContext(): SeedAuditContext | undefined {
  return storage.getStore();
}

/** Run `fn` (sync or async) with seed audit attribution active. */
export function withSeedAuditContext<T>(ctx: SeedAuditContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export interface SeedAuditableEntry {
  actor: string;
  action: string;
  target: string;
}

/**
 * Apply the active seed audit context to one audit entry. Pure and
 * default-preserving: with no context the entry is returned unchanged.
 */
export function applySeedAuditContext<T extends SeedAuditableEntry>(
  entry: T,
  ctx: SeedAuditContext | undefined = getSeedAuditContext(),
): T {
  if (!ctx) return entry;
  return {
    ...entry,
    actor: ctx.actor,
    action: `${ctx.actionPrefix}${entry.action}`,
    target: `${ctx.targetPrefix}${entry.target}`,
  };
}
