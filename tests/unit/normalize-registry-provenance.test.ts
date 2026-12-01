/**
 * Tests for normalize-registry-provenance.ts v1.2.0 (T-20261201-008):
 * - resolveVariantName() reads variant.json `name` with basename fallback (checkout-dir invariant)
 * - CLI classifies L2 variant-overlay scripts under worktree/adoption-named directories
 * - L0 <-> L1 mirror byte-identity
 *
 * @version 1.0.0
 */
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resolveVariantName } from "../../scripts/normalize-registry-provenance.ts";

const WORKSPACE_ROOT = resolve(import.meta.dir, "..", "..");
const SCRIPT = join(WORKSPACE_ROOT, "scripts", "normalize-registry-provenance.ts");
const tmpDirs: string[] = [];

afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

describe("normalize-registry-provenance resolveVariantName (T-20261201-008)", () => {
  test("reads variant.json name field even when checkout directory name differs (worktree / ADR-0107 adoption)", () => {
    const base = mkdtempSync(join(tmpdir(), "nrp-wt-"));
    tmpDirs.push(base);
    const wtDir = join(base, "QuickDL-worktree");
    mkdirSync(wtDir, { recursive: true });
    writeFileSync(join(wtDir, "variant.json"), JSON.stringify({ name: "co-utility" }));
    expect(resolveVariantName(wtDir)).toBe("co-utility");
  });

  test("falls back to basename when variant.json is absent, lacks name, or is malformed", () => {
    const base = mkdtempSync(join(tmpdir(), "nrp-fb-"));
    tmpDirs.push(base);
    const absent = join(base, "co-deck");
    mkdirSync(absent, { recursive: true });
    expect(resolveVariantName(absent)).toBe("co-deck");

    writeFileSync(join(absent, "variant.json"), JSON.stringify({}));
    expect(resolveVariantName(absent)).toBe("co-deck");

    writeFileSync(join(absent, "variant.json"), "{ invalid json");
    expect(resolveVariantName(absent)).toBe("co-deck");
  });

  test("CLI classifies variant-overlay script as L2|L2-only inside a non-slug worktree directory", () => {
    const fakeWs = mkdtempSync(join(tmpdir(), "nrp-ws-"));
    tmpDirs.push(fakeWs);
    mkdirSync(join(fakeWs, "templates", "common", "scripts"), { recursive: true });
    mkdirSync(join(fakeWs, "templates", "co-deck", "scripts", "co-deck"), { recursive: true });
    writeFileSync(join(fakeWs, "templates", "co-deck", "scripts", "co-deck", "probe.ts"), "// probe\n");

    const proj = join(fakeWs, "Projects", "co-deck-pr99-wt");
    mkdirSync(join(proj, "scripts", "co-deck"), { recursive: true });
    writeFileSync(join(proj, "variant.json"), JSON.stringify({ name: "co-deck" }));
    writeFileSync(join(proj, "scripts", "co-deck", "probe.ts"), "// probe\n");
    writeFileSync(
      join(proj, "scripts", "SCRIPTS.md"),
      [
        "# Scripts",
        "",
        "## Registry",
        "",
        "| Script | Source | Version | Status | Notes | Extra | Layer | Pair |",
        "|--------|--------|---------|--------|-------|-------|-------|------|",
        "| `co-deck/probe.ts` | L0 | 1.0.0 | active | test | — | common | — |",
        "",
      ].join("\n"),
    );

    const res = spawnSync(process.execPath, [SCRIPT, "--dry", "--root", proj], {
      encoding: "utf-8",
      timeout: 30000,
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("co-deck/probe.ts: L0|common → L2|L2-only");
  });

  test("L0 <-> L1 mirror byte-identity", () => {
    const l0 = readFileSync(join(WORKSPACE_ROOT, "scripts", "normalize-registry-provenance.ts"), "utf-8");
    const l1 = readFileSync(
      join(WORKSPACE_ROOT, "templates", "common", "scripts", "normalize-registry-provenance.ts"),
      "utf-8",
    );
    expect(l1).toBe(l0);
  });
});
