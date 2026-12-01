/**
 * Hub-consumed scope resolution tests for skill-lifecycle-audit.ts v1.16.0 (U-20261201-001).
 * @version 1.0.0
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildAllowedScopes,
  isValidScope,
  resolveHubConsumedScopes,
} from "../../scripts/skill-lifecycle-audit.ts";

const tmpDirs: string[] = [];

afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

describe("skill-lifecycle-audit hub-consumed scopes (U-20261201-001)", () => {
  test("resolves co-develop hub scope for co-game from root docs/workspace-schema.json", () => {
    const rootDir = join(import.meta.dir, "..", "..");
    const scopes = resolveHubConsumedScopes(rootDir, ["co-game"]);
    expect(scopes).toContain("co-develop");
    const allowed = buildAllowedScopes(["co-game", ...scopes]);
    expect(isValidScope("co-develop", allowed)).toBe(true);
    expect(isValidScope("co-game", allowed)).toBe(true);
    expect(isValidScope("unconsumed-variant", allowed)).toBe(false);
    // No empty entries that would produce a trailing pipe in formatted messages.
    expect(allowed.every((s) => s.length > 0)).toBe(true);
    expect(allowed.join(" | ").endsWith("| ")).toBe(false);
  });

  test("resolves hub.consumes declarations from variant.json (object and string rows)", () => {
    const dir = mkdtempSync(join(tmpdir(), "sla-hub-scopes-"));
    tmpDirs.push(dir);
    writeFileSync(
      join(dir, "variant.json"),
      JSON.stringify({
        name: "co-game",
        hub: {
          consumes: [
            { domain: "co-develop", hub_variant: "co-develop", minimum_version: "1.0.0" },
            "co-security",
          ],
        },
      }),
    );
    const scopes = resolveHubConsumedScopes(dir, ["co-game"]);
    expect(scopes).toEqual(["co-develop", "co-security"]);
  });

  test("ignores hub_topology entries that do not target this variant", () => {
    const dir = mkdtempSync(join(tmpdir(), "sla-hub-other-"));
    tmpDirs.push(dir);
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(
      join(dir, "docs", "workspace-schema.json"),
      JSON.stringify({
        hub_topology: {
          entries: [
            {
              asset: "x",
              domain: "co-security",
              hub_variant: "co-security",
              consumers: [{ variant: "co-develop" }],
            },
          ],
        },
      }),
    );
    expect(resolveHubConsumedScopes(dir, ["co-game"])).toEqual([]);
  });

  test("fails open on unreadable variant.json or workspace-schema.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "sla-hub-malformed-"));
    tmpDirs.push(dir);
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "variant.json"), "{invalid json");
    writeFileSync(join(dir, "docs", "workspace-schema.json"), "{invalid json");
    expect(resolveHubConsumedScopes(dir, ["co-game"])).toEqual([]);
  });
});
