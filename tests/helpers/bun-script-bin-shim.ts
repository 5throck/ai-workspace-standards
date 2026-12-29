// @version 1.0.0
// Windows CI portability for test-only Bun-script binaries (PR #2793): several fixtures
// pass a `.ts` script as an executable path (e.g. CO_WORKSPACE_DOCKER_BIN). POSIX can
// exec the shebang directly; Windows Bun.spawn rejects that script with EFTYPE
// ("inappropriate file type or format"). This test-only shim mirrors the existing
// HERMES_BIN_PREFIX: "bun" convention used by the Hermes/agy fixtures: a registered
// script argv is rewritten at the spawn boundary to [process.execPath, script, ...args],
// while every other command passes through untouched. It runs on every platform so the
// translated argv path is exercised by local/POSIX suites too.
//
// Registrations are reference-counted per path and each returns an idempotent disposer.
// The exact original spawn functions are restored only when the final registration is
// released AND this shim still owns the globals (a later external patch is never clobbered).
const binRefs = new Map<string, number>();

interface ShimState {
  originalSpawn: typeof Bun.spawn;
  originalSpawnSync: typeof Bun.spawnSync;
  shimSpawn: typeof Bun.spawn;
  shimSpawnSync: typeof Bun.spawnSync;
}
let state: ShimState | null = null;

function rewriteArgv(argv: readonly string[]): string[] {
  const first = argv[0];
  if (first !== undefined && binRefs.has(first)) return [process.execPath, ...argv];
  return [...argv];
}

function rewriteOptions(options: unknown): unknown {
  if (!options || typeof options !== "object") return options;
  const maybe = options as { cmd?: unknown };
  if (!Array.isArray(maybe.cmd) || maybe.cmd.some((arg) => typeof arg !== "string")) return options;
  const rewritten = rewriteArgv(maybe.cmd as string[]);
  if (rewritten.length === maybe.cmd.length && rewritten.every((value, index) => value === maybe.cmd[index])) return options;
  return { ...maybe, cmd: rewritten };
}

function rewriteArgs(args: unknown[]): unknown[] {
  if (Array.isArray(args[0])) args[0] = rewriteArgv(args[0] as string[]);
  else if (args[0] && typeof args[0] === "object") args[0] = rewriteOptions(args[0]);
  return args;
}

function install(): ShimState {
  const originalSpawn = Bun.spawn;
  const originalSpawnSync = Bun.spawnSync;
  const shimSpawn = ((...args: unknown[]) => {
    return Reflect.apply(originalSpawn, Bun, rewriteArgs(args));
  }) as unknown as typeof Bun.spawn;
  const shimSpawnSync = ((...args: unknown[]) => {
    return Reflect.apply(originalSpawnSync, Bun, rewriteArgs(args));
  }) as unknown as typeof Bun.spawnSync;
  Bun.spawn = shimSpawn;
  Bun.spawnSync = shimSpawnSync;
  const next: ShimState = { originalSpawn, originalSpawnSync, shimSpawn, shimSpawnSync };
  state = next;
  return next;
}

function uninstallIfUnused(): void {
  if (binRefs.size > 0 || !state) return;
  const current = state;
  state = null;
  if (Bun.spawn === current.shimSpawn) Bun.spawn = current.originalSpawn;
  if (Bun.spawnSync === current.shimSpawnSync) Bun.spawnSync = current.originalSpawnSync;
}

/** Register a Bun-script path used as a spawned executable by product code. */
export function registerBunScriptBin(path: string): () => void {
  binRefs.set(path, (binRefs.get(path) ?? 0) + 1);
  if (!state) install();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const count = binRefs.get(path) ?? 0;
    if (count <= 1) binRefs.delete(path);
    else binRefs.set(path, count - 1);
    uninstallIfUnused();
  };
}
