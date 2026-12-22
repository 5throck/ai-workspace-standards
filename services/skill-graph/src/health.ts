/**
 * Static liveness endpoint for the skill-graph gateway.
 *
 * @version 1.0.0
 * (2026-12-22, T-20261222-004 — spec docs/designs/2026-12-22-review-findings-remediation-design.md)
 */
import { SCHEMA_VERSION } from "./migrations.ts";

export const HEALTH_PATH = "/healthz";

export function healthPayload(): { ok: true; service: "skill-graph"; schemaVersion: number } {
  return { ok: true, service: "skill-graph", schemaVersion: SCHEMA_VERSION };
}

export function healthResponse(): Response {
  return Response.json(healthPayload(), {
    status: 200,
    headers: { "cache-control": "no-store" },
  });
}
