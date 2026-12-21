/**
 * Schema versioning for the stateless skill-graph service.
 *
 * @version 1.0.0
 * (2026-12-22, T-20261222-004 — spec docs/designs/2026-12-22-review-findings-remediation-design.md)
 *
 * The service has no database and performs no persistent-store migrations:
 * the backend builds an in-memory snapshot from the read-only workspace and
 * project graphs. This schema version tracks the dashboard snapshot/health
 * contract consumed by the gateway so a rolling image upgrade can detect a
 * contract mismatch; rollback is redeploying the previous image and requires
 * no data downgrade or restore.
 */
export const SCHEMA_VERSION = 2;

/** True when a caller-declared snapshot schema version is supported. */
export function isSupportedSchemaVersion(version: number): boolean {
  return version === SCHEMA_VERSION;
}
