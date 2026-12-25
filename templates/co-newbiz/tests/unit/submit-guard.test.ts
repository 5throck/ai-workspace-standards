import { describe, expect, test } from "bun:test";
import { runExclusive, type SubmitGuard } from "../../app/web-next/lib/submit-guard.ts";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

describe("runExclusive", () => {
  test("a second call while the first is in flight is skipped", async () => {
    const guard: SubmitGuard = { current: false };
    const d = deferred();
    let runs = 0;
    const first = runExclusive(guard, async () => { runs++; await d.promise; });
    const second = await runExclusive(guard, async () => { runs++; });
    expect(second).toBe(false);
    expect(runs).toBe(1);
    d.resolve();
    expect(await first).toBe(true);
    expect(runs).toBe(1);
  });

  test("runs again after the first call settles", async () => {
    const guard: SubmitGuard = { current: false };
    let runs = 0;
    await runExclusive(guard, async () => { runs++; });
    expect(guard.current).toBe(false);
    expect(await runExclusive(guard, async () => { runs++; })).toBe(true);
    expect(runs).toBe(2);
  });

  test("releases the guard and rethrows when fn rejects", async () => {
    const guard: SubmitGuard = { current: false };
    await expect(runExclusive(guard, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(guard.current).toBe(false);
    expect(await runExclusive(guard, async () => {})).toBe(true);
  });

  test("releases the guard and rethrows when fn throws synchronously", async () => {
    const guard: SubmitGuard = { current: false };
    const sync = (() => { throw new Error("sync-boom"); }) as unknown as () => Promise<void>;
    await expect(runExclusive(guard, sync)).rejects.toThrow("sync-boom");
    expect(guard.current).toBe(false);
    expect(await runExclusive(guard, async () => {})).toBe(true);
  });
});
