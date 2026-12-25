export class TrainingError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;
  constructor(code: string, status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "TrainingError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function asTrainingError(err: unknown, fallbackCode = "apply_failed", fallbackStatus = 500): TrainingError {
  if (err instanceof TrainingError) return err;
  const code = (err as { code?: unknown })?.code;
  if (typeof code === "string" && code === "training_profile_required") {
    return new TrainingError(
      "training_profile_required",
      403,
      err instanceof Error
        ? err.message
        : "Training scenario operations require CO_NEWBIZ_DEPLOYMENT_PROFILE=training.",
    );
  }
  return new TrainingError(
    fallbackCode,
    fallbackStatus,
    err instanceof Error ? err.message : "Training scenario operation failed.",
  );
}
