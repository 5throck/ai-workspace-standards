import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { scrubConstitutionRefs } from "../../scripts/lib/constitution-scrub.ts";
import { scrubConstitutionRefs as mirrorScrub } from "../../templates/common/scripts/lib/constitution-scrub.ts";

const root = resolve(import.meta.dir, "../..");

describe("shared scrubber and delivery receipts", () => {
  test("propagation preserves the shared scrubber byte-for-byte and behavior", () => {
    const source = readFileSync(join(root, "scripts/lib/constitution-scrub.ts"), "utf8");
    const mirror = readFileSync(join(root, "templates/common/scripts/lib/constitution-scrub.ts"), "utf8");
    expect(scrubConstitutionRefs(source, "scripts/lib/constitution-scrub.ts")).toBe(source);
    expect(scrubConstitutionRefs(source, "C:\\repo\\scripts\\lib\\constitution-scrub.ts")).toBe(source);
    expect(mirror).toBe(source);
    const input = 'const prefix = "//"; // CONSTITUTION.md\n';
    expect(mirrorScrub(input, "scripts/other.ts")).toBe(scrubConstitutionRefs(input, "scripts/other.ts"));
  });

  test("project upgrade receipt cannot become a variant template during promotion", () => {
    for (const variant of readdirSync(join(root, "templates"), { withFileTypes: true })) {
      if (variant.isDirectory()) {
        expect(existsSync(join(root, "templates", variant.name, ".claude/last-upgrade-delivery.json"))).toBe(false);
      }
    }
    const source = mkdtempSync(join(tmpdir(), "promotion-receipt-"));
    try {
      mkdirSync(join(source, ".claude"), { recursive: true });
      writeFileSync(join(source, ".claude/last-upgrade-delivery.json"), '{"project":"fixture"}\n');
      writeFileSync(join(source, ".claude/custom.json"), '{"variant":true}\n');
      const result = spawnSync(process.execPath, [join(root, "scripts/project-to-variant.ts"), "--source", source, "--target", "co-zzreceiptskip", "--dry-run"], { encoding: "utf8", timeout: 120000 });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Skipped         : 1");
      expect(result.stdout).toContain("Variant-unique  : 1");
      expect(result.stdout).not.toContain("[DRY] .claude/last-upgrade-delivery.json");
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  }, 120000);
});
