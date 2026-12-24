export interface SubmitGuard {
  current: boolean;
}

/** Runs `fn` only when no run is in flight. Returns false when skipped. Always releases, then rethrows fn's error. */
export async function runExclusive(guard: SubmitGuard, fn: () => Promise<void>): Promise<boolean> {
  if (guard.current) return false;
  guard.current = true;
  try {
    await fn();
    return true;
  } finally {
    guard.current = false;
  }
}
