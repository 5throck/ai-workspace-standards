// @version 1.2.1
// v1.2.1 (2026-12-15, U-20261215-002): biome strict-profile compliance — format,
// import order, no non-null assertions, template literal.
// Guards the handbook mobile sidebar drawer (SIDEBAR-DRAWER v1) contract:
// CSS block, page templates, sidebar-toggle.js, and the "every var() is defined"
// invariant that a past undefined-token bug (--line-height) violated.
//
// Paths resolve ../../skills/handbook from both templates/common/scripts/tests
// and a delivered project's scripts/tests.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SKILL = resolve(import.meta.dir, "..", "..", "skills", "handbook");
const THEME_SCRIPT = resolve(import.meta.dir, "..", "handbook", "apply-handbook-theme.ts");
const CSS_PATH = join(SKILL, "assets", "css", "handbook-components.css");
const TOGGLE_PATH = join(SKILL, "assets", "js", "sidebar-toggle.js");
const TEMPLATES_DIR = join(SKILL, "templates");

const css = readFileSync(CSS_PATH, "utf-8");

/** Return the body of the first `@media (max-width: 900px) { ... }` block. */
function mediaBlock(source: string, query: string): string {
  const start = source.indexOf(query);
  expect(start).toBeGreaterThanOrEqual(0);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error(`unterminated media block: ${query}`);
}

describe("handbook-components.css — mobile drawer block", () => {
  test("carries the SIDEBAR-DRAWER v1 marker", () => {
    expect(css).toContain("/* SIDEBAR-DRAWER v1 */");
  });

  test("900px block holds the drawer rules", () => {
    const block = mediaBlock(css, "@media (max-width: 900px)");
    expect(block).toContain(".layout > nav");
    expect(block).toContain(".sidebar-toggle");
    expect(block).toContain(".sidebar-backdrop");
    expect(block).toContain("html.sidebar-open");
    expect(block).toContain("html:not(.sidebar-js)");
    expect(block).toContain("scroll-margin-top: 72px");
  });

  test("900px block never lets main clip content (wrap tokens, shrink children, scroll schedule tables)", () => {
    const block = mediaBlock(css, "@media (max-width: 900px)");
    expect(block).toMatch(/\.reading\s*\{\s*overflow-wrap:\s*break-word;/);
    expect(block).toMatch(/\.reading code\s*\{\s*overflow-wrap:\s*anywhere;/);
    expect(block).toMatch(/\.compare-col,\s*\.col,\s*\.level-desc\s*\{\s*min-width:\s*0;/);
    expect(block).toMatch(/\.table-schedule\s*\{\s*overflow-x:\s*auto;/);
    // a scrolling table needs column floors, or overflow-wrap:anywhere squeezes it to one character per line
    expect(block).toMatch(/\.table-schedule td:nth-child\(1\)\s*\{\s*min-width:\s*18ch;/);
    expect(block).toMatch(/\.table-schedule td:nth-child\(2\)\s*\{\s*min-width:\s*24ch;/);
  });

  test("an opaque strip sits behind the fixed controls below their z-index, scoped to sidebar pages, hidden in print", () => {
    const block = mediaBlock(css, "@media (max-width: 900px)");
    const strip = block.match(/html\.sidebar-js body::before\s*\{([^}]*)\}/);
    expect(strip).not.toBeNull();
    const stripBody = strip?.[1] ?? "";
    expect(stripBody).toContain("position: fixed");
    expect(stripBody).toMatch(/z-index:\s*140;/);
    expect(stripBody).toContain("var(--bg)");
    expect(mediaBlock(css, "@media print")).toContain("html.sidebar-js body::before");
  });

  test("640px block lets long values wrap inside .version-box/.variant-list instead of being clipped", () => {
    const block = mediaBlock(css, "@media (max-width: 640px)");
    expect(block).toMatch(
      /\.version-box,\s*\.variant-list\s*\{\s*grid-template-columns:\s*fit-content\(45%\)\s*minmax\(0,\s*1fr\);/,
    );
    expect(block).toMatch(/\.vvalue,\s*\.variant-row > \*\s*\{\s*min-width:\s*0;\s*overflow-wrap:\s*anywhere;/);
  });

  test("the old 200px phone sidebar is gone", () => {
    expect(css).not.toMatch(/nav\s*\{\s*width:\s*200px/);
  });

  test("toggle and backdrop are hidden outside the media query", () => {
    expect(css).toMatch(/\n\.sidebar-toggle,\s*\.sidebar-backdrop\s*\{\s*display:\s*none;\s*\}/);
  });

  test("print hides the toggle/backdrop and releases the scroll lock", () => {
    const print = mediaBlock(css, "@media print");
    expect(print).toContain(".sidebar-toggle");
    expect(print).toContain(".sidebar-backdrop");
    expect(print).toMatch(/html,\s*body\s*\{\s*overflow:\s*visible\s*!important/);
  });

  test("every var(--x) is defined by the azure theme output", () => {
    const dir = mkdtempSync(join(tmpdir(), "hb-drawer-theme-"));
    try {
      mkdirSync(join(dir, "docs", "assets", "css"), { recursive: true });
      const run = Bun.spawnSync(["bun", THEME_SCRIPT, "--project", dir, "--theme", "azure"]);
      expect(run.exitCode).toBe(0);
      const vars = readFileSync(join(dir, "docs", "assets", "css", "handbook-variables.css"), "utf-8");
      const defined = new Set([...vars.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
      const used = new Set([...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]));
      const undefinedTokens = [...used].filter((t) => !defined.has(t));
      expect(undefinedTokens).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("page templates", () => {
  const files = readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith(".html"));

  test("the 8 page templates exist", () => {
    expect(files.length).toBe(8);
  });

  for (const f of files) {
    const html = readFileSync(join(TEMPLATES_DIR, f), "utf-8");
    const isSidebar = /<div\b[^>]*\bclass="(?:[^"]*\s)?layout(?:\s[^"]*)?"/.test(html);

    test(`${f}: CSP meta, no inline <style>/<script>, flat asset paths`, () => {
      expect(html).toContain('http-equiv="Content-Security-Policy"');
      expect(html).toContain("script-src 'self'");
      expect(html).not.toMatch(/<style[\s>]/i);
      expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/i);
      expect(html).not.toContain("assets/js/");
    });

    if (isSidebar) {
      test(`${f}: sidebar page loads sidebar-toggle.js in <head> after the components CSS, without defer`, () => {
        const head = html.match(/<head[\s>][\s\S]*?<\/head>/i)?.[0] ?? "";
        expect(head).toMatch(
          /handbook-components\.css">\s*<script src="(?:\.\.\/)*assets\/sidebar-toggle\.js"><\/script>/,
        );
        expect(html).toMatch(/<div class="layout">\s*<nav>/);
        expect(html).not.toContain('<nav class="chapter-nav"');
      });
    } else {
      test(`${f}: sidebar-less page does not load sidebar-toggle.js`, () => {
        expect(html).not.toContain("sidebar-toggle.js");
      });
    }
  }
});

describe("sidebar-toggle.js", () => {
  const js = readFileSync(TOGGLE_PATH, "utf-8");

  test("wires the a11y contract", () => {
    expect(js).toContain("aria-expanded");
    expect(js).toContain("aria-controls");
    expect(js).toContain("sidebar-js");
    expect(js).toContain("sidebar-open");
  });

  test("is ES5 with no inline styles", () => {
    expect(js).not.toMatch(/=>|\bconst\b|\blet\b/);
    expect(js).not.toMatch(/\.style\.|setAttribute\(\s*['"]style['"]/);
  });

  test("scaffold source set includes every canonical JS asset", () => {
    const expected = [
      "copy-code.js",
      "dark-mode-toggle.js",
      "diagram-zoom.js",
      "inpage-search.js",
      "lang-switcher.js",
      "sidebar-toggle.js",
      "site-search.js",
    ];
    const present = readdirSync(join(SKILL, "assets", "js"));
    for (const name of expected) expect(present).toContain(name);
  });

  test("injected-widget JS no longer ships <style> injection", () => {
    for (const name of ["inpage-search.js", "site-search.js"]) {
      const src = readFileSync(join(SKILL, "assets", "js", name), "utf-8");
      expect(src).not.toContain("createElement('style')");
      expect(src).not.toContain("--color-");
    }
  });
});

describe("migrate-sidebar-drawer.ts", () => {
  const SCRIPT = resolve(import.meta.dir, "..", "handbook", "migrate-sidebar-drawer.ts");
  let docs: string;

  const PAGE = (head: string) =>
    `<!DOCTYPE html>\n<html lang="ko">\n<head>\n  <meta charset="UTF-8">\n${head}</head>\n<body>\n<div class="layout">\n<nav></nav>\n<main></main>\n</div>\n</body>\n</html>\n`;
  const LINK = '  <link rel="stylesheet" href="assets/css/handbook-components.css">\n';

  function run(...extra: string[]) {
    return Bun.spawnSync(["bun", SCRIPT, "--docs-dir", docs, ...extra]);
  }

  beforeEach(() => {
    docs = mkdtempSync(join(tmpdir(), "hb-migrate-"));
    mkdirSync(join(docs, "ch01"), { recursive: true });
    mkdirSync(join(docs, "assets"), { recursive: true });
    writeFileSync(join(docs, "assets", "sidebar-toggle.js"), "/* stub */\n");
    writeFileSync(join(docs, "a.html"), PAGE(LINK));
    writeFileSync(join(docs, "ch01", "b.html"), PAGE(LINK.replace("assets/", "../assets/")));
    writeFileSync(join(docs, "ch01", "crlf.html"), PAGE(LINK.replace("assets/", "../assets/")).replace(/\n/g, "\r\n"));
    writeFileSync(
      join(docs, "index.html"),
      `<html lang="ko"><head>${LINK}</head><body><div class="wrap"></div></body></html>\n`,
    );
  });

  afterEach(() => {
    rmSync(docs, { recursive: true, force: true });
  });

  test("--check reports missing pages (exit 1) and writes nothing", () => {
    const before = readFileSync(join(docs, "a.html"), "utf-8");
    const r = run("--check");
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toContain("a.html");
    expect(readFileSync(join(docs, "a.html"), "utf-8")).toBe(before);
  });

  test("inserts a depth-relative script line after the CSS link, preserves EOL, skips index pages", () => {
    expect(run().exitCode).toBe(0);
    const a = readFileSync(join(docs, "a.html"), "utf-8");
    expect(a).toContain(`${LINK}  <script src="assets/sidebar-toggle.js"></script>\n</head>`);
    const b = readFileSync(join(docs, "ch01", "b.html"), "utf-8");
    expect(b).toContain('<script src="../assets/sidebar-toggle.js"></script>');
    const crlf = readFileSync(join(docs, "ch01", "crlf.html"), "utf-8");
    expect(crlf).toContain('.css">\r\n  <script src="../assets/sidebar-toggle.js"></script>\r\n</head>');
    expect(crlf).not.toMatch(/[^\r]\n/);
    expect(readFileSync(join(docs, "index.html"), "utf-8")).not.toContain("sidebar-toggle.js");
  });

  test("is idempotent and --check is clean afterwards", () => {
    run();
    const snapshot = ["a.html", "ch01/b.html", "ch01/crlf.html"].map((f) => readFileSync(join(docs, f), "utf-8"));
    const second = run();
    expect(second.exitCode).toBe(0);
    expect(second.stdout.toString()).toContain("0 page(s) changed");
    expect(["a.html", "ch01/b.html", "ch01/crlf.html"].map((f) => readFileSync(join(docs, f), "utf-8"))).toEqual(
      snapshot,
    );
    expect(run("--check").exitCode).toBe(0);
    expect(existsSync(join(docs, "assets", "sidebar-toggle.js"))).toBe(true);
  });
});
