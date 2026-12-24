// Dedicated training deployment profile guard (ADR-0238 §2, design §9.1/§9.2).
// Apply/remove/reset are allowed ONLY when CO_NEWBIZ_DEPLOYMENT_PROFILE=training.
// Standard/dev/prod instances refuse regardless of system_mode or DB path.
//
// The profile primitive also drives §9.2 runtime suppression: scheduled jobs
// return `training_profile_skipped` and external integration clients fail
// closed with `training_blocked` before any network call.
import {
  assertIntegrationAllowed,
  deploymentProfile,
  isTrainingProfile,
  TrainingBlockedError,
  type DeploymentProfile,
} from "../../../../db/lib/deployment-profile.ts";

export { assertIntegrationAllowed, deploymentProfile, isTrainingProfile, TrainingBlockedError };
export type { DeploymentProfile };

export class TrainingProfileRequiredError extends Error {
  readonly code = "training_profile_required";
  readonly status = 403 as const;
  constructor(
    message = "Training scenario operations require CO_NEWBIZ_DEPLOYMENT_PROFILE=training (dedicated training profile).",
  ) {
    super(message);
    this.name = "TrainingProfileRequiredError";
  }
}

/** Throws TrainingProfileRequiredError unless the process runs the training profile. */
export function assertTrainingProfile(env: Record<string, string | undefined> = process.env): void {
  if (!isTrainingProfile(env)) throw new TrainingProfileRequiredError();
}

const TRAINING_WARN_ENV_KEYS = new Set([
  "DART_API_KEY",
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "ECOS_API_KEY",
  "KRX_API_KEY",
  "KOSIS_API_KEY",
  "LAW_API_OC",
  "DATA_GO_KR_API_KEY",
]);
const LLM_INTEGRATION_KEYS = new Set(["CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL", "CO_NEWBIZ_LLM_BASE_URL"]);
const NOTIFY_ENV_KEY = /^NOTIFY_[A-Z0-9_]+$/;

/**
 * Names (never values) of external-integration env vars that are set while the
 * training profile is active. Used for the startup warning required by §9.2 as
 * defense in depth — runtime guards still fail closed regardless.
 */
export function trainingProfileConfiguredIntegrationKeys(
  env: Record<string, string | undefined> = process.env,
): string[] {
  if (!isTrainingProfile(env)) return [];
  const found = new Set<string>();
  for (const [key, raw] of Object.entries(env)) {
    if (typeof raw !== "string" || raw.trim() === "") continue;
    const value = raw.trim();
    if (key === "CO_NEWBIZ_LLM_PROVIDER") {
      if (value.toLowerCase() !== "none") found.add(key);
      continue;
    }
    if (key === "CO_NEWBIZ_KOFIA_COLLECT") {
      if (value === "on") found.add(key);
      continue;
    }
    if (TRAINING_WARN_ENV_KEYS.has(key) || LLM_INTEGRATION_KEYS.has(key) || NOTIFY_ENV_KEY.test(key)) {
      found.add(key);
    }
  }
  return [...found].sort();
}
