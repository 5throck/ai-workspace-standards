// @version 1.1.1
// v1.1.1 (2026-12-15, U-20261215-002): biome strict-profile format/import-order compliance.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkStructure } from "../handbook/check-structure.ts";

// Regression fixtures: each injected defect mirrors a real production bug
// found in the handbook repos (extra </div>, nested code-block, "</div>d>",
// extra </p>, orphaned language variant).
describe("check-structure.ts", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(tmpdir(), `check-structure-test-${Date.now()}`);
    mkdirSync(join(tmpDir, "docs"), { recursive: true });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeHtml(name: string, html: string): void {
    writeFileSync(join(tmpDir, "docs", name), html, "utf-8");
  }

  const CLEAN = `<!DOCTYPE html>
<html lang="ko">
<head><title>Test</title></head>
<body>
  <div class="layout">
  <main>
  <article>
    <p>Hello</p>
    <div class="code-block">
<pre><code>x</code></pre>
<button type="button" class="copy-btn">복사</button>
    </div>
  </article>
  </main>
  </div>
</body>
</html>`;

  test("clean file passes all checks", () => {
    writeHtml("index.html", CLEAN);
    expect(checkStructure(join(tmpDir, "docs"))).toEqual([]);
  });

  test("catches extra </div> that closes outer tags (layout/article)", () => {
    // The exact defect that broke ch09/ch11 in intro-to-ai-harness.
    writeHtml("index.html", CLEAN.replace("</div>\n  </article>", "</div>\n  </div>\n  </article>"));
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("closes an outer tag"))).toBe(true);
  });

  test('catches nested <div class="code-block">', () => {
    writeHtml(
      "index.html",
      CLEAN.replace('<div class="code-block">\n<pre>', '<div class="code-block">\n<div class="code-block">\n<pre>'),
    );
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes('nested <div class="code-block">'))).toBe(true);
  });

  test("catches stray characters after closing tag (</div>d>)", () => {
    // The exact defect found in ch02_en.
    writeHtml("index.html", CLEAN.replace("</div>\n  </article>", "</div>d>\n  </article>"));
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("stray characters after closing tag"))).toBe(true);
  });

  test("catches extra </p> with no matching open tag", () => {
    // The exact defect found in multi-agent-harness-handbook lecture-guide files.
    writeHtml("index.html", CLEAN.replace("<p>Hello</p>", "<p>Hello</p></p>"));
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("unmatched </p>"))).toBe(true);
  });

  test("catches unclosed <p> at end of file", () => {
    writeHtml("index.html", `<!DOCTYPE html>\n<html lang="ko">\n<body>\n  <p>Hello`);
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("unclosed <p> at end of file"))).toBe(true);
  });

  test("catches <p> left open when a block closes (misnest)", () => {
    // Mirrors the multi-agent-harness-handbook workflows ja defect: a <p>
    // left open before </article> is reported as a misnest.
    writeHtml("index.html", CLEAN.replace("<p>Hello</p>", "<p>Hello"));
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("still open: <p>"))).toBe(true);
  });

  test("catches language variant without base file", () => {
    writeHtml("index_en.html", CLEAN);
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("without base file"))).toBe(true);
  });

  test("catches pre/copy-btn mismatch", () => {
    writeHtml("index.html", CLEAN.replace('<button type="button" class="copy-btn">복사</button>', ""));
    const errors = checkStructure(join(tmpDir, "docs"));
    expect(errors.some((e) => e.detail.includes("copy-btn count"))).toBe(true);
  });

  // Conditional rule ⑧ — the drawer script must be in <head> of every sidebar page
  // once assets/sidebar-toggle.js exists (index pages are exempt, so the generic
  // "present on every page" rule can never enforce it).
  describe("sidebar-toggle.js conditional rule", () => {
    const WITH_SCRIPT = CLEAN.replace(
      "<head><title>Test</title></head>",
      '<head><title>Test</title><script src="assets/sidebar-toggle.js"></script></head>',
    );
    const INDEX_PAGE =
      '<!DOCTYPE html>\n<html lang="ko">\n<head><title>Home</title></head>\n<body><div class="wrap"></div></body>\n</html>';

    function addToggleAsset(): void {
      mkdirSync(join(tmpDir, "docs", "assets"), { recursive: true });
      writeFileSync(join(tmpDir, "docs", "assets", "sidebar-toggle.js"), "/* stub */", "utf-8");
    }

    test("sidebar page without the script fails when the asset exists", () => {
      addToggleAsset();
      writeHtml("a.html", CLEAN);
      const errors = checkStructure(join(tmpDir, "docs"));
      expect(errors.some((e) => e.file === "a.html" && e.detail.includes("sidebar-toggle.js"))).toBe(true);
    });

    test("script outside <head> does not satisfy the rule", () => {
      addToggleAsset();
      writeHtml("a.html", CLEAN.replace("</body>", '<script src="assets/sidebar-toggle.js"></script></body>'));
      const errors = checkStructure(join(tmpDir, "docs"));
      expect(errors.some((e) => e.file === "a.html" && e.detail.includes("in <head>"))).toBe(true);
    });

    test("sidebar page with the script in <head> passes; index page is exempt", () => {
      addToggleAsset();
      writeHtml("a.html", WITH_SCRIPT);
      writeHtml("index.html", INDEX_PAGE);
      expect(checkStructure(join(tmpDir, "docs"))).toEqual([]);
    });

    test("rule is inert when the asset does not exist", () => {
      writeHtml("a.html", CLEAN);
      expect(checkStructure(join(tmpDir, "docs"))).toEqual([]);
    });
  });
});
