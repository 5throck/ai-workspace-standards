import { describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isLiveAutomationRun } from "../../scripts/watchdog-automation-stop.ts";
import { acquireLock, readLock } from "../../scripts/automation-lock.ts";

const script = resolve("scripts/automation-lock.ts");
const stop = resolve("scripts/stop-gate.ts");

describe("persistent automation lock", () => {
  test("watchdog sees the owner while its command runs, another run is refused, and the owner releases", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "runner-lock-"));
    const owner = spawn("bun", [script, "run", "unified-automation", "--state-dir", stateDir, "--", "bun", "-e", "await Bun.sleep(1500)"], { stdio: ["ignore", "pipe", "pipe"] });
    await new Promise<void>((resolveReady, reject) => {
      owner.stdout.once("data", () => resolveReady());
      owner.once("error", reject);
      owner.once("exit", () => reject(new Error("owner exited before acquiring lock")));
    });
    const lock = JSON.parse(readFileSync(join(stateDir, "automation-unified-automation.lock"), "utf8"));
    expect(lock.pid).toBe(owner.pid);
    expect(isLiveAutomationRun({ stateDir }).live).toBe(true);
    const second = spawnSync("bun", [script, "run", "unified-automation", "--state-dir", stateDir, "--", "true"]);
    expect(second.status).toBe(1);
    expect(await new Promise<number | null>((done) => owner.once("exit", done))).toBe(0);
    expect(isLiveAutomationRun({ stateDir }).live).toBe(false);
  });

  test("foreign or corrupt lock is never broken by supervised run", () => {
    const stateDir = mkdtempSync(join(tmpdir(), "runner-lock-"));
    const path = join(stateDir, "automation-unified-automation.lock");
    for (const value of ['{"name":"unified-automation","pid":1,"hostname":"other-host","acquiredAt":"2026-01-01"}', "broken"]) {
      writeFileSync(path, value);
      const run = spawnSync("bun", [script, "run", "unified-automation", "--state-dir", stateDir, "--", "true"]);
      expect(run.status).toBe(1);
      expect(readFileSync(path, "utf8")).toBe(value);
    }
  });

  test("malformed stop events fail closed", () => {
    const cwd = mkdtempSync(join(tmpdir(), "runner-stop-"));
    const state = join(cwd, ".pipeline-state");
    mkdirSync(state);
    for (const body of ['{"events":[{}]}', '{"events":[null]}', '{"events":[{"timestamp":"invalid"}]}', '{}']) {
      writeFileSync(join(state, "automation-stop"), body);
      const result = spawnSync("bun", [stop, "--run-start", "2026-01-01T00:00:00Z"], { cwd });
      expect(result.status).toBe(2);
    }
  });

  test("stop gate reads an explicitly shared state directory", () => {
    const cwd = mkdtempSync(join(tmpdir(), "runner-checkout-"));
    const shared = mkdtempSync(join(tmpdir(), "runner-shared-"));
    writeFileSync(join(shared, "automation-stop"), JSON.stringify({ events: [{ timestamp: "2026-01-02T00:00:00Z", reason: "stop" }] }));
    const result = spawnSync("bun", [stop, "--state-dir", shared, "--run-start", "2026-01-01T00:00:00Z"], { cwd });
    expect(result.status).toBe(1);
  });

  test("old events are left intact so a watchdog writer cannot lose a concurrent stop", () => {
    const shared = mkdtempSync(join(tmpdir(), "runner-shared-"));
    const path = join(shared, "automation-stop");
    const body = JSON.stringify({ events: [{ timestamp: "2025-01-02T00:00:00Z" }] });
    writeFileSync(path, body);
    const result = spawnSync("bun", [stop, "--state-dir", shared, "--run-start", "2026-01-01T00:00:00Z"]);
    expect(result.status).toBe(0);
    expect(readFileSync(path, "utf8")).toBe(body);
  });

  test("legacy acquire cannot falsely claim a persistent unified-runner lock", () => {
    const result = spawnSync("bun", [script, "acquire", "unified-automation"]);
    expect(result.status).toBe(1);
  });

  // Windows child.kill("SIGTERM") terminates the child without delivering a catchable signal,
  // so the graceful-release assertion is POSIX-only (the hold path itself is platform-neutral).
  test.skipIf(process.platform === "win32")("hold owns the lock for its lifetime, refuses a second holder, and releases on SIGTERM", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "runner-hold-"));
    const owner = spawn("bun", [script, "hold", "unified-automation", "--state-dir", stateDir], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise<void>((resolveReady, reject) => {
      owner.stdout.once("data", () => resolveReady());
      owner.once("error", reject);
      owner.once("exit", () => reject(new Error("hold exited before acquiring lock")));
    });
    const record = readLock("unified-automation", { stateDir });
    expect(record?.pid).toBe(owner.pid);
    const refused = acquireLock("unified-automation", { stateDir });
    expect(refused.ok).toBe(false);
    expect((refused as { state: string }).state).toBe("held-live");
    const second = spawnSync("bun", [script, "hold", "unified-automation", "--state-dir", stateDir]);
    expect(second.status).toBe(1);
    owner.kill("SIGTERM");
    expect(await new Promise<number | null>((done) => owner.once("exit", done))).toBe(0);
    expect(readLock("unified-automation", { stateDir })).toBeNull();
  });

  test("hold refuses when another live lock exists and never breaks it", () => {
    const stateDir = mkdtempSync(join(tmpdir(), "runner-hold-"));
    const path = join(stateDir, "automation-unified-automation.lock");
    const body = JSON.stringify({
      name: "unified-automation",
      pid: process.pid,
      hostname: hostname(),
      acquiredAt: new Date().toISOString(),
    });
    writeFileSync(path, body);
    const result = spawnSync("bun", [script, "hold", "unified-automation", "--state-dir", stateDir]);
    expect(result.status).toBe(1);
    expect(readFileSync(path, "utf8")).toBe(body);
  });

  test("hold fails closed on stale, foreign, and corrupt locks", () => {
    const stateDir = mkdtempSync(join(tmpdir(), "runner-hold-"));
    const path = join(stateDir, "automation-unified-automation.lock");
    for (const value of [
      JSON.stringify({ name: "unified-automation", pid: 999999, hostname: hostname(), acquiredAt: "2026-01-01" }),
      JSON.stringify({ name: "unified-automation", pid: 1, hostname: "other-host", acquiredAt: "2026-01-01" }),
      "broken",
    ]) {
      writeFileSync(path, value);
      const result = spawnSync("bun", [script, "hold", "unified-automation", "--state-dir", stateDir]);
      expect(result.status).toBe(1);
      expect(readFileSync(path, "utf8")).toBe(value);
    }
  });
});
