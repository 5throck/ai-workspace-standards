/**
 * co-workspace external images: the manifest is the only place that names a version, and
 * `external-images.ts env` hands compose digests. Offline: no docker, no network.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { verifyProjectExternalDeps } from "../../scripts/lib/external-deps.ts";

const SERVICE = resolve(import.meta.dir, "../../services/co-workspace");
const SCRIPT = join(SERVICE, "scripts/external-images.ts");
const manifest = () => JSON.parse(readFileSync(join(SERVICE, "external-deps.json"), "utf8"));
const byId = (id: string) => manifest().dependencies.find((d: { id: string }) => d.id === id);

function env(path?: string): { code: number; out: string; err: string } {
  const r = Bun.spawnSync([process.execPath, SCRIPT, "env", ...(path ? [path] : [])]);
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

describe("manifest", () => {
  test("declares LibreChat, Valkey and MongoDB only", () =>
    expect(manifest().dependencies.map((d: { id: string }) => d.id)).toEqual(["librechat", "valkey", "mongodb"]));

  test("every entry has a digest and an exact tag", () => {
    for (const d of manifest().dependencies) {
      expect(d.pin).toMatch(/^v?\d+\.\d+\.\d+$/);
      expect(d.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    }
  });

  test("LibreChat is the pinned release of the design", () => {
    expect(byId("librechat").pin).toBe("v0.8.9");
    expect(byId("librechat").digest).toBe("sha256:4a3967a47031c1fdba8302a6a341be7671101e40b617f7934ba25aac69fcea2b");
  });

  test("licenses and decisions", () => {
    expect(byId("librechat").license).toBe("MIT");
    expect(byId("valkey").license).toBe("BSD-3-Clause");
    expect(byId("valkey").license_decision).toBeUndefined();
    expect(byId("mongodb").license).toBe("SSPL-1.0");
    expect(byId("mongodb").license_decision).toBe("DEC-20261224-03");
  });

  test("passes the offline checks", () => {
    const fails = verifyProjectExternalDeps(SERVICE, { manifestOnly: true }).findings.filter(
      (f) => f.severity !== "pass",
    );
    expect(fails).toEqual([]);
  });
});

describe("external-images env", () => {
  test("prints one digest reference for each entry, never a tag", () => {
    const r = env();
    expect(r.code).toBe(0);
    expect(r.out.trim().split("\n")).toEqual([
      `LIBRECHAT_IMAGE=${byId("librechat").image}@${byId("librechat").digest}`,
      `VALKEY_IMAGE=${byId("valkey").image}@${byId("valkey").digest}`,
      `MONGODB_IMAGE=${byId("mongodb").image}@${byId("mongodb").digest}`,
    ]);
  });

  test("exits 1 and prints no variable when an entry has no digest", () => {
    const dir = mkdtempSync(join(tmpdir(), "cow-images-"));
    try {
      const doc = manifest();
      delete doc.dependencies[2].digest;
      writeFileSync(join(dir, "external-deps.json"), JSON.stringify(doc));
      const r = env(join(dir, "external-deps.json"));
      expect(r.code).toBe(1);
      expect(r.out).toBe("");
      expect(r.err).toContain("mongodb");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("an unknown command exits 2", () => {
    expect(Bun.spawnSync([process.execPath, SCRIPT, "nope"]).exitCode).toBe(2);
  });
});

describe("compose files", () => {
  test("take every image from a variable", () => {
    const dir = join(SERVICE, "docker/librechat");
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /compose.*\.ya?ml$/.test(f)) : [];
    for (const f of files) {
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(/^\s*image:\s*(\S+)/gm)) {
        expect(m[1]).toMatch(/^["']?\$\{[A-Z_]+_IMAGE(:\?[^}]*)?\}["']?$/);
      }
    }
  });
});
