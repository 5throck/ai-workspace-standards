import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareTombstoneRetraction, retractTombstoneFile, writeDeliveryManifestIfUnchanged } from "../../scripts/helpers/clear-delivery-tombstone";

describe("exact delivery tombstone retraction", () => {
  test("retracts only the exact tombstone and baseline and appends an audit row", () => {
    const input = { schemaVersion: 2, tombstones: { ".mcp.json": { hash: "a" }, "other": { hash: "b" } }, baselines: { ".mcp.json": { hash: "c" }, "other": { hash: "d" } }, decisions: [{ path: "old" }], project: "test" };
    const before = JSON.stringify(input);
    const result = prepareTombstoneRetraction(input, ".mcp.json");
    expect(JSON.stringify(input)).toBe(before);
    expect(result.removed).toEqual(["tombstone", "baseline"]);
    expect(result.manifest.tombstones).toEqual({ other: { hash: "b" } });
    expect(result.manifest.baselines).toEqual({ other: { hash: "d" } });
    expect(result.manifest.decisions).toMatchObject([{ path: "old" }, { path: ".mcp.json", verdict: "TOMBSTONE_CLEARED", severity: "INFO" }]);
    expect(result.manifest.project).toBe("test");
    expect(prepareTombstoneRetraction(result.manifest, ".mcp.json").changed).toBe(false);
  });
  test("refuses malformed manifests and non-exact paths", () => {
    for (const path of ["", "../a", "/a", "a/*", "a\\b", "a//b"]) {
      expect(() => prepareTombstoneRetraction({ schemaVersion: 2 }, path)).toThrow();
    }
    expect(() => prepareTombstoneRetraction({ schemaVersion: 1 }, "a")).toThrow();
    expect(() => prepareTombstoneRetraction({ schemaVersion: 2, decisions: {} }, "a")).toThrow();
  });
  test("preserves a delivered baseline when there is no matching tombstone", () => {
    const input = { schemaVersion: 2, tombstones: { other: {} }, baselines: { ".mcp.json": { hash: "delivered" } }, decisions: [] };
    const result = prepareTombstoneRetraction(input, ".mcp.json");
    expect(result.changed).toBe(false);
    expect(result.removed).toEqual([]);
    expect(result.manifest).toEqual(input);
  });
  test("preview is read-only and apply records only the selected retraction", () => {
    const dir = mkdtempSync(join(tmpdir(), "tombstone-retraction-test-"));
    const file = join(dir, "delivery.json");
    const original = JSON.stringify({ schemaVersion: 2, tombstones: { ".mcp.json": {}, other: {} }, baselines: { ".mcp.json": {}, other: {} }, decisions: [] });
    writeFileSync(file, original);
    expect(retractTombstoneFile(file, ".mcp.json", false).changed).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(original);
    expect(retractTombstoneFile(file, ".mcp.json", true).removed).toEqual(["tombstone", "baseline"]);
    const after = JSON.parse(readFileSync(file, "utf8"));
    expect(after.tombstones).toEqual({ other: {} });
    expect(after.baselines).toEqual({ other: {} });
    expect(after.decisions[0].verdict).toBe("TOMBSTONE_CLEARED");
    expect(retractTombstoneFile(file, ".mcp.json", true).changed).toBe(false);
  });
  test("refuses symlink manifests and an existing lock", () => {
    const dir = mkdtempSync(join(tmpdir(), "tombstone-retraction-test-"));
    const file = join(dir, "delivery.json");
    const link = join(dir, "delivery-link.json");
    const original = JSON.stringify({ schemaVersion: 2, tombstones: { ".mcp.json": {} } });
    writeFileSync(file, original);
    symlinkSync(file, link);
    expect(() => retractTombstoneFile(link, ".mcp.json", true)).toThrow();
    writeFileSync(join(dir, ".tombstone-retraction.lock"), "active");
    expect(() => retractTombstoneFile(file, ".mcp.json", true)).toThrow();
    expect(readFileSync(file, "utf8")).toBe(original);
  });
  test("a delivery writer refuses an outdated manifest snapshot", () => {
    const dir = mkdtempSync(join(tmpdir(), "tombstone-retraction-test-"));
    const file = join(dir, "delivery.json");
    writeFileSync(file, "changed by another writer");
    expect(() => writeDeliveryManifestIfUnchanged(file, "old snapshot", "stale update")).toThrow();
    expect(readFileSync(file, "utf8")).toBe("changed by another writer");
  });
  test("CLI previews without writing and applies only to a clean project manifest", () => {
    const dir = mkdtempSync(join(tmpdir(), "tombstone-retraction-repo-"));
    expect(Bun.spawnSync(["git", "init", "-q", dir]).exitCode).toBe(0);
    mkdirSync(join(dir, ".claude"));
    const file = join(dir, ".claude", "last-upgrade-delivery.json");
    const original = JSON.stringify({ schemaVersion: 2, tombstones: { ".mcp.json": {} }, baselines: { ".mcp.json": {} }, decisions: [] });
    writeFileSync(file, original);
    expect(Bun.spawnSync(["git", "-C", dir, "add", ".claude/last-upgrade-delivery.json"]).exitCode).toBe(0);
    expect(Bun.spawnSync(["git", "-C", dir, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture"]).exitCode).toBe(0);
    const script = join(import.meta.dir, "../../scripts/retract-delivery-tombstone.ts");
    const run = (...flags: string[]) => Bun.spawnSync([process.execPath, script, dir, ".mcp.json", ...flags], { stdout: "pipe", stderr: "pipe" });
    // The child's output is piped, so assert on it explicitly: a bare
    // `expect(r.exitCode).toBe(0)` reported only "Received: 1" on Windows CI and
    // hid the script's actual error message. Include both streams in the
    // failure so any future platform failure is diagnosable from the log.
    const describeRun = (r: ReturnType<typeof run>): string => {
      const stdout = Buffer.from(r.stdout ?? []).toString("utf8").trim();
      const stderr = Buffer.from(r.stderr ?? []).toString("utf8").trim();
      return `exitCode=${r.exitCode}\n--- stdout ---\n${stdout || "(empty)"}\n--- stderr ---\n${stderr || "(empty)"}`;
    };
    const expectExit = (r: ReturnType<typeof run>, expected: number) => {
      if (r.exitCode !== expected) {
        throw new Error(`Expected exit code ${expected} but got ${r.exitCode}\n${describeRun(r)}`);
      }
    };
    expectExit(run(), 0);
    expect(readFileSync(file, "utf8")).toBe(original);
    expectExit(run("--apply"), 0);
    expect(JSON.parse(readFileSync(file, "utf8")).decisions[0].verdict).toBe("TOMBSTONE_CLEARED");
    expectExit(run("--apply"), 1);
  });
});
