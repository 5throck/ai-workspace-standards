/**
 * Regression tests for dev-sync 1.67.2 (U-20261218-002, upstream co-work):
 * a first /sync from main/master creates the pr/<timestamp>-<slug> branch at
 * step 5, after step 2 writes the memory session marker. The marker used to
 * carry branch=main and merge-gate refused the pipeline's own block with
 * marker_mismatch / foreign_session_marker. The planned PR branch name is now
 * resolved before step 2 and shared with step 5.
 *
 * dev-sync.ts is a monolithic top-level-await script (not import-safe), so the
 * invariant is pinned structurally, matching the pipeline-order house pattern.
 *
 * @version 1.0.0
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, test, expect } from "bun:test";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const devSyncSource = readFileSync(resolve(workspaceRoot, "scripts", "dev-sync.ts"), "utf-8");

describe("dev-sync session marker names the planned PR branch (U-20261218-002)", () => {
  test("planned branch is computed before the session marker line", () => {
    const planned = devSyncSource.indexOf("plannedPrBranch = computePrBranchName(msg)");
    const marker = devSyncSource.indexOf("const sessionMarkerLine =");
    expect(planned).toBeGreaterThan(-1);
    expect(marker).toBeGreaterThan(-1);
    expect(planned).toBeLessThan(marker);
  });

  test("main/master branch resolution maps to the planned PR branch before the marker", () => {
    const block = devSyncSource.slice(
      devSyncSource.indexOf("if (sessionBranch === \"main\" || sessionBranch === \"master\")"),
      devSyncSource.indexOf("const sessionMarkerLine ="),
    );
    expect(block).toContain("plannedPrBranch = computePrBranchName(msg)");
    expect(block).toContain("sessionBranch = plannedPrBranch");
  });

  test("step 5 reuses the same planned branch instead of recomputing a timestamp", () => {
    const step5 = devSyncSource.indexOf("branch = plannedPrBranch ?? computePrBranchName(msg)");
    expect(step5).toBeGreaterThan(-1);
    // The old step-5 inline slug/timestamp block must be gone.
    expect(devSyncSource).not.toContain("const timestamp = `${d.getFullYear()}");
  });

  test("detached HEAD plans the PR branch before the marker and creates it in step 5 (v1.67.6)", () => {
    const marker = devSyncSource.indexOf("const sessionMarkerLine =");
    const detachedPlan = devSyncSource.indexOf("if (detachedHead) {");
    expect(detachedPlan).toBeGreaterThan(-1);
    expect(detachedPlan).toBeLessThan(marker);
    const step5 = devSyncSource.indexOf("const detachedCheckout = currentBranch === \"\" || currentBranch === \"HEAD\";");
    expect(step5).toBeGreaterThan(-1);
    expect(devSyncSource.slice(step5, step5 + 500)).toContain("plannedPrBranch ?? computePrBranchName(msg)");
  });
});
