import { beforeEach, describe, expect, test, afterEach } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildManifest, verifyBundle, type Manifest } from "../../services/co-workspace/src/workspace/manifest";

const SCRIPT = "scripts/co-consult/md-to-report.ts";
let teamDir: string;
let manifest: Manifest;
beforeEach(async () => {
  teamDir = mkdtempSync(join(tmpdir(), "cows-man-"));
  mkdirSync(join(teamDir, "scripts/co-consult"), { recursive: true });
  mkdirSync(join(teamDir, "python"));
  writeFileSync(join(teamDir, SCRIPT), "console.log(1)\n");
  writeFileSync(join(teamDir, "python/normalize.py"), "print(1)\n");
  manifest = await buildManifest(teamDir, "co-consult");
  writeFileSync(join(teamDir, "manifest.json"), JSON.stringify(manifest));
});
afterEach(() => rmSync(teamDir, { recursive: true, force: true }));

describe("script manifest", () => {
  test("an unchanged bundle verifies and returns the script hash", async () => {
    expect(await verifyBundle(teamDir, manifest, SCRIPT)).toEqual({ sha256: manifest.files[SCRIPT] });
    expect(Object.keys(manifest.files)).toEqual(["python/normalize.py", SCRIPT]);
    expect(manifest.bundleHash).toMatch(/^[0-9a-f]{64}$/);
  });
  test("a changed script does not run", async () => {
    appendFileSync(join(teamDir, SCRIPT), "\n// x");
    await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("hash mismatch");
  });
  test("a changed Python helper blocks the script that uses it", async () => {
    appendFileSync(join(teamDir, "python/normalize.py"), "\n# x");
    await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("hash mismatch");
  });
  test("a missing, unlisted or linked file blocks", async () => {
    writeFileSync(join(teamDir, "scripts/co-consult/new.ts"), "x");
    await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("unlisted");
    rmSync(join(teamDir, "scripts/co-consult/new.ts"));
    rmSync(join(teamDir, "python/normalize.py"));
    await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("missing");
    symlinkSync("/etc/hosts", join(teamDir, "python/normalize.py"));
    await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("symbolic link");
  });
  test("only a listed script or python file is runnable", async () => {
    for (const s of ["scripts/co-consult/new.ts", "output/a.ts", "../x", "manifest.json", "constructor", "__proto__"]) {
      await expect(verifyBundle(teamDir, manifest, s)).rejects.toThrow("not a team script");
    }
  });
  test("a manifest edited without its bundle hash is refused", async () => {
    const forged = { ...manifest, files: { ...manifest.files, "scripts/co-consult/new.ts": "0".repeat(64) } };
    await expect(verifyBundle(teamDir, forged, SCRIPT)).rejects.toThrow("bundle hash");
  });
});
