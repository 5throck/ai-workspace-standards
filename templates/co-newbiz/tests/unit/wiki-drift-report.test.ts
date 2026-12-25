// @version 1.0.0
/**
 * wiki-drift-report.ts unit tests — missing / stale / orphan / draft detection
 * across locale wiki trees (multilingual coverage design 2026-12-19 §9.1/§9.5).
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWikiDriftReport } from "../../scripts/co-newbiz/wiki-drift-report.ts";
import { parseFrontmatter } from "../../scripts/co-newbiz/sync-wiki-projection.ts";

function bodyHash(raw: string): string {
  return createHash("sha256").update(parseFrontmatter(raw).body).digest("hex");
}

function masterHome(extra = ""): string {
  return `---\nid: Home\nlang: ko\ndoc_type: explanation\nverified_on: 2026-11-19\n---\n# 홈\n\n본문${extra}\n`;
}

function enHome(hash: string, reviewStatus = "draft"): string {
  return `---\nid: Home\nlang: en\ncounterpart: Home\ndoc_type: explanation\nsource_verified_on: 2026-11-19\nverified_on: 2026-12-21\nverified_build: dev-7748\ntranslated_from_build: dev-7748\ntranslated_from_hash: ${hash}\nreview_status: ${reviewStatus}\n---\n# Home\n\nBody\n`;
}

function makeFixture(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "wiki-drift-fixture-"));
  mkdirSync(join(root, "ko"), { recursive: true });
  mkdirSync(join(root, "en"), { recursive: true });
  writeFileSync(join(root, "ko", "Home.md"), masterHome());
  writeFileSync(join(root, "ko", "_Sidebar.md"), "**[홈](Home.md)**\n");
  writeFileSync(join(root, "en", "_Sidebar.md"), "**[Home](Home.md)**\n");
  writeFileSync(join(root, "en", "Home.md"), enHome(bodyHash(masterHome())));
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe("buildWikiDriftReport", () => {
  test("the repository's ko/en/ja trees are in sync (no missing, stale or orphan pages)", () => {
    const report = buildWikiDriftReport();
    expect(report.ok).toBe(true);
    expect(report.locales.map((l) => l.locale)).toEqual(["en", "ja"]);
    for (const locale of report.locales) {
      expect(locale.missing).toEqual([]);
      expect(locale.stale).toEqual([]);
      expect(locale.orphan).toEqual([]);
      expect(locale.pageCount).toBe(42);
    }
  });

  test("a fresh translated tree passes; draft pages are listed without failing", () => {
    const { root, cleanup } = makeFixture();
    try {
      const report = buildWikiDriftReport({ wikiRoot: root, masterLocale: "ko" });
      expect(report.ok).toBe(true);
      expect(report.locales).toHaveLength(1);
      const en = report.locales[0];
      expect(en.locale).toBe("en");
      expect(en.pageCount).toBe(1);
      expect(en.missing).toEqual([]);
      expect(en.stale).toEqual([]);
      expect(en.orphan).toEqual([]);
      expect(en.draft).toEqual(["Home"]);
    } finally {
      cleanup();
    }
  });

  test("a changed master body marks the translated page stale", () => {
    const { root, cleanup } = makeFixture();
    try {
      writeFileSync(join(root, "ko", "Home.md"), masterHome("\n추가 문장."));
      const report = buildWikiDriftReport({ wikiRoot: root, masterLocale: "ko" });
      expect(report.ok).toBe(false);
      expect(report.locales[0].stale).toHaveLength(1);
      expect(report.locales[0].stale[0].reasons.join(" ")).toContain("source body hash changed");
    } finally {
      cleanup();
    }
  });

  test("a changed source verified_on date marks the translated page stale", () => {
    const { root, cleanup } = makeFixture();
    try {
      const raw = masterHome();
      writeFileSync(join(root, "ko", "Home.md"), raw.replace("verified_on: 2026-11-19", "verified_on: 2026-12-01"));
      const report = buildWikiDriftReport({ wikiRoot: root, masterLocale: "ko" });
      // hash also changed because frontmatter is excluded? verified_on is frontmatter, so body hash is
      // unchanged but source_verified_on differs.
      expect(report.ok).toBe(false);
      expect(report.locales[0].stale[0].reasons.join(" ")).toContain("source verified_on changed");
    } finally {
      cleanup();
    }
  });

  test("a legacy filename alias in counterpart still matches the master page and can be stale", () => {
    const { root, cleanup } = makeFixture();
    try {
      const koRaw = "---\nid: 01-start\nlang: ko\ndoc_type: tutorial\nverified_on: 2026-11-19\n---\n# 시작\n\n본문\n";
      writeFileSync(join(root, "ko", "01-시작.md"), koRaw);
      writeFileSync(
        join(root, "en", "01-start.md"),
        "---\nid: 01-start\nlang: en\ncounterpart: 01-시작\nreview_status: draft\ntranslated_from_hash: stale-hash\n---\n# Start\n",
      );
      const report = buildWikiDriftReport({ wikiRoot: root, masterLocale: "ko" });
      expect(report.ok).toBe(false);
      const en = report.locales[0];
      expect(en.missing).toEqual([]);
      expect(en.orphan).toEqual([]);
      expect(en.stale.map((s) => s.id)).toEqual(["01-start"]);
    } finally {
      cleanup();
    }
  });

  test("missing translations and orphan pages are both reported", () => {
    const { root, cleanup } = makeFixture();
    try {
      writeFileSync(
        join(root, "ko", "01-start.md"),
        "---\nid: 01-start\nlang: ko\nverified_on: 2026-11-19\n---\n# 시작\n\n본문\n",
      );
      writeFileSync(
        join(root, "en", "99-orphan.md"),
        "---\nid: 99-orphan\nlang: en\ncounterpart: 99-orphan\nreview_status: draft\n---\n# Orphan\n",
      );
      const report = buildWikiDriftReport({ wikiRoot: root, masterLocale: "ko" });
      expect(report.ok).toBe(false);
      expect(report.locales[0].missing.map((m) => m.id)).toEqual(["01-start"]);
      expect(report.locales[0].orphan.map((o) => o.id)).toEqual(["99-orphan"]);
    } finally {
      cleanup();
    }
  });
});
