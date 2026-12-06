import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDeliveryManifest, UnsupportedDeliveryManifestVersionError } from "../../scripts/lib/upgrade-policy.ts";

describe("adopt-project index step (graft → trail rename, F1)", () => {
  const src = readFileSync(resolve(import.meta.dir, "..", "..", "scripts", "adopt-project.ts"), "utf-8");

  test("runs plain `trail build`, never the retired graft spellings", () => {
    expect(src).toContain('spawnSync("trail", ["build"]');
    expect(src).not.toContain('spawnSync("graft"');
    expect(src).not.toContain("@nanonets/graft");
  });

  test("reads delivered files through the shared versioned manifest contract without adopting a project", () => {
    expect(src).toContain('import { parseDeliveryManifest } from "./lib/upgrade-policy.ts";');
    expect(src).toContain('const manifest = parseDeliveryManifest(readFileSync(manifestPath, "utf8"));');
    expect(src).toContain("report.deliveredManifest = manifest.files ?? [];");

    for (const raw of [
      '{"schemaVersion":1,"files":["docs/a.md"]}',
      '{"schemaVersion":2,"files":["docs/a.md"],"baselines":{}}',
      '{"schemaVersion":3,"files":["docs/a.md"],"projectKeeps":{}}',
    ]) {
      expect(parseDeliveryManifest(raw).files).toEqual(["docs/a.md"]);
    }
    expect(() => parseDeliveryManifest('{"schemaVersion":4,"files":["docs/a.md"]}')).toThrow(
      UnsupportedDeliveryManifestVersionError,
    );
  });
});
