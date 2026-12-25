// Shared deployment-profile primitive (ADR-0238 §2, design §9.1/§9.2).
//
// Lowest-layer home so db/lib (notify transports), scripts/lib (safeFetch) and
// app/web-next/lib (training/profile.ts, LLM, search, source clients) can all
// share one rule without violating the db/lib layering boundary. The public
// re-export remains app/web-next/lib/training/profile.ts.
export type DeploymentProfile = "standard" | "training";

export const TRAINING_BLOCKED_CODE = "training_blocked" as const;
export const TRAINING_PROFILE_SKIPPED = "training_profile_skipped" as const;

export function deploymentProfile(env: Record<string, string | undefined> = process.env): DeploymentProfile {
  return env.CO_NEWBIZ_DEPLOYMENT_PROFILE === "training" ? "training" : "standard";
}

export function isTrainingProfile(env: Record<string, string | undefined> = process.env): boolean {
  return deploymentProfile(env) === "training";
}

/**
 * Fail-closed error for external integration clients in the training profile.
 * No outbound network call may leave the process while training mode is active.
 */
export class TrainingBlockedError extends Error {
  readonly code = TRAINING_BLOCKED_CODE;
  readonly status = 403 as const;
  constructor(
    message = "External integration calls are disabled in the training deployment profile (training_blocked).",
  ) {
    super(message);
    this.name = "TrainingBlockedError";
  }
}

/** Throws TrainingBlockedError when the training deployment profile is active. */
export function assertIntegrationAllowed(env: Record<string, string | undefined> = process.env): void {
  if (isTrainingProfile(env)) throw new TrainingBlockedError();
}
