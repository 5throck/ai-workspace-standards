#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): server-side
//          minimum interval between manual POST /api/refresh triggers.
//
// The dashboard refresh trigger rebuilds the snapshot from disk sources; an
// unthrottled loop of POSTs is a local CPU/disk amplification vector. The
// limiter tracks the last allowed trigger and returns a typed retry hint when
// a caller asks again inside the interval. Clock and interval are injected so
// the rule is unit-testable without sleeping.

export const REFRESH_MIN_INTERVAL_MS = 10_000;

export type RefreshGate = { allowed: true } | { allowed: false; retryAfterMs: number };

export class RefreshRateLimiter {
  private lastAllowedAtMs: number | null = null;

  constructor(readonly minIntervalMs: number = REFRESH_MIN_INTERVAL_MS) {}

  /** Record and allow this attempt, or deny it with the remaining wait. A
   * non-positive interval disables limiting (used by tests that exercise
   * repeated refresh flows). */
  attempt(nowMs: number): RefreshGate {
    if (this.minIntervalMs > 0 && this.lastAllowedAtMs !== null) {
      const elapsed = nowMs - this.lastAllowedAtMs;
      if (elapsed < this.minIntervalMs) {
        return { allowed: false, retryAfterMs: this.minIntervalMs - Math.max(0, elapsed) };
      }
    }
    this.lastAllowedAtMs = nowMs;
    return { allowed: true };
  }
}
