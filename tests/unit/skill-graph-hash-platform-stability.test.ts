// skill-graph-hash-platform-stability.test.ts — pins U-20261130-003
// (design docs/designs/2026-11-30-skillgraph-hash-platform-independence-design.md):
// 1. The S2 variant-token compensation must derive its slug from variant.json's
//    `name` field — a property of the REPO — never from basename(ROOT), a checkout
//    directory artifact. v2.2.0's basename derivation silently no-opped the
//    compensation in fresh worktrees/temp clones whose directory name differs from
//    the slug, baking uncompensated content_hash values into committed projections
//    that failed every properly-named checkout's drift gate (co-export PR #86,
//    co-abap PR #265, co-safety PR #248 — "darwin never passes ubuntu").
// 2. contentHash must be invariant across line-ending styles (LF / CRLF / lone CR).
// 3. Output-affecting ordering must be locale-independent (compareCodeUnit).

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { contentHash, compareCodeUnit, frontmatterVersion, normalizeForHash } from "../../scripts/lib/skill-graph-compat.ts";
import { resolveVariantName } from "../../scripts/generate-skill-graph.ts";

const BODY = [
  "---",
  "name: hash-stability-probe",
  "version: 1.0.0",
  "---",
  "",
  "Run `bun scripts/co-zed/probe.ts` under `scripts/co-zed/`.",
  "",
].join("\n");

describe("U-20261130-003: variant-token slug derives from variant.json `name`, not the checkout dir", () => {
  test("a worktree-shaped checkout (dir name != slug) still compensates with the repo's slug", () => {
    // The exact repro of the defect: regeneration ran in a fresh worktree whose
    // directory name is not the variant slug.
    const work = mkdtempSync(join(tmpdir(), "sk-hash-wt-"));
    const project = join(work, "co-zed-pr42-wt");
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, "variant.json"), JSON.stringify({ name: "co-zed", variant: "co-zed" }));
    try {
      expect(resolveVariantName(project)).toBe("co-zed");
      const raw = "`scripts/co-zed/probe.ts`";
      // Compensation must fire: the slug collapses to the token form.
      expect(normalizeForHash(raw, resolveVariantName(project))).toBe(normalizeForHash(raw, "co-zed"));
      // And it must differ from the uncompensated form (the defect's committed value).
      expect(contentHash(BODY, resolveVariantName(project))).not.toBe(contentHash(BODY));
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  test("the derived name is checkout-shape invariant: slug-named and worktree-named checkouts hash identically", () => {
    const work = mkdtempSync(join(tmpdir(), "sk-hash-shape-"));
    const slugNamed = join(work, "co-zed", "co-zed"); // CI checkout shape <repo>/<repo>
    const worktree = join(work, "wt-co-zed"); // house fresh-worktree shape
    for (const dir of [slugNamed, worktree]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "variant.json"), JSON.stringify({ name: "co-zed" }));
    }
    try {
      expect(resolveVariantName(slugNamed)).toBe(resolveVariantName(worktree));
      expect(contentHash(BODY, resolveVariantName(slugNamed))).toBe(contentHash(BODY, resolveVariantName(worktree)));
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  test("a variant.json without a usable `name` falls back to basename (v2.2.0 fixture behavior preserved)", () => {
    const work = mkdtempSync(join(tmpdir(), "sk-hash-legacy-"));
    const project = join(work, "co-legacy");
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, "variant.json"), "{}");
    try {
      expect(resolveVariantName(project)).toBe("co-legacy");
      writeFileSync(join(project, "variant.json"), "{ not json");
      expect(resolveVariantName(project)).toBe("co-legacy");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe("U-20261130-003: hash invariance across line-ending styles", () => {
  test("LF, CRLF, and lone-CR bodies hash identically", () => {
    const lf = "line one\nline `co-zed/two`\nline three\n";
    const crlf = lf.replace(/\n/g, "\r\n");
    const loneCr = lf.replace(/\n/g, "\r");
    expect(contentHash(crlf)).toBe(contentHash(lf));
    expect(contentHash(loneCr)).toBe(contentHash(lf));
    expect(contentHash(crlf, "co-zed")).toBe(contentHash(lf, "co-zed"));
    // Frontmatter stamp stripping must survive CRLF too (pre-existing behavior).
    expect(contentHash(BODY.replace(/\n/g, "\r\n"), "co-zed")).toBe(contentHash(BODY, "co-zed"));
  });

  test("the lone-CR fold is zero-shift for LF-only content", () => {
    const lf = "a\nb\n";
    // The new fold itself is a no-op on LF-only text (no lone CRs to rewrite)…
    expect(lf.replace(/\r(?!\n)/g, "\n")).toBe(lf);
    // …and the overall result equals the pre-1.3.0 normalization (EOF strip aside).
    expect(normalizeForHash(lf)).toBe("a\nb");
  });
  test("frontmatterVersion folds LF, CRLF, and lone-CR identically (T-20261201-005)", () => {
    expect(frontmatterVersion(BODY)).toBe("1.0.0");
    expect(frontmatterVersion(BODY.replace(/\n/g, "\r\n"))).toBe("1.0.0");
    expect(frontmatterVersion(BODY.replace(/\n/g, "\r"))).toBe("1.0.0");
  });
});

describe("U-20261130-003: compareCodeUnit is locale-independent ordering", () => {
  test("orders by UTF-16 code units, unlike ICU collation for punctuation-adjacent ids", () => {
    // In ICU collation punctuation can compare differently than code units; the
    // committed projection must use code units so macOS and Linux agree byte-wise.
    expect(compareCodeUnit("a", "b")).toBeLessThan(0);
    expect(compareCodeUnit("b", "a")).toBeGreaterThan(0);
    expect(compareCodeUnit("same", "same")).toBe(0);
    // Deliberate code-unit answers for separator-bearing ids:
    expect(compareCodeUnit("skill:x/a", "skill:x-a")).toBeGreaterThan(0); // "/" (0x2F) > "-" (0x2D)
    expect(compareCodeUnit("adr:0001", "agent:x")).toBeLessThan(0); // "d" < "g"
    const ids = ["skill:x/a", "skill:x-a", "adr:0001", "agent:x"];
    // Full order pinned: "adr" < "agent"; "-" (0x2D) < "/" (0x2F) within skill:x*.
    expect([...ids].sort(compareCodeUnit)).toEqual(["adr:0001", "agent:x", "skill:x-a", "skill:x/a"]);
  });
});
