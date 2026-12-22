/**
 * Structured JSON logging for the skill-graph gateway.
 *
 * @version 1.0.0
 * (2026-12-22, T-20261222-004 — spec docs/designs/2026-12-22-review-findings-remediation-design.md)
 */
export function logEvent(event: string, fields: Record<string, unknown> = {}): void {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "info",
      service: "skill-graph",
      event,
      ...fields,
    }),
  );
}
