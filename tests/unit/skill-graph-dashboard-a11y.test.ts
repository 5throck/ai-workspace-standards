import { test, expect, describe } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ── WCAG 2.1 AA automated audit (static checks + contrast math) ──────────────
// Not a certified audit: it pins the machine-checkable parts of the standard
// that the UI implements (landmarks, names, keyboard, focus, reduced motion,
// text contrast). Screen-reader walkthroughs remain a manual checklist item.

const UI = join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-ui");
const html = readFileSync(join(UI, "index.html"), "utf-8");
const css = readFileSync(join(UI, "app.css"), "utf-8");
const cssFlat = css.replace(/\s+/g, " ");
const js = readFileSync(join(UI, "app.js"), "utf-8");

function cssVar(name: string): string {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`missing css var --${name}`);
  return m[1]!;
}
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * f(ch[0]!) + 0.7152 * f(ch[1]!) + 0.0722 * f(ch[2]!);
}
function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("WCAG 2.1 AA automated audit", () => {
  test("document metadata and landmarks", () => {
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('name="viewport"');
    expect(html).toMatch(/<title[^>]*>[^<]+<\/title>/);
    expect(html).toContain("<header");
    expect(html).toContain("<nav");
    expect(html).toMatch(/<nav[^>]*aria-label="Dashboard view"/);
    expect(html).toContain("<main");
    expect(html).toContain("<footer");
    expect(html).toMatch(/<main[^>]*>/);
  });

  test("every form control has a programmatic label or aria-label", () => {
    // selects and inputs in index.html must sit inside a <label> element
    const controls = html.match(/<(select|input)\b[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(8);
    for (const tag of controls) {
      // find the tag's position; the enclosing label must open before it
      const idx = html.indexOf(tag);
      const before = html.slice(0, idx);
      const lastLabelOpen = before.lastIndexOf("<label");
      const lastLabelClose = before.lastIndexOf("</label>");
      const hasAria = /\baria-label=/.test(tag);
      expect(hasAria || lastLabelOpen > lastLabelClose).toBe(true);
    }
  });

  test("interactive icons/buttons carry accessible names", () => {
    // arrow/zoom buttons use aria-label; text buttons have text
    for (const key of ['orbit.left', 'orbit.right', 'orbit.up', 'orbit.down', 'orbit.in', 'orbit.out']) {
      expect(js).toContain(`T("${key}")`);
    }
    // canvas has an accessible name + keyboard focusability
    expect(html).toMatch(/<canvas[^>]*aria-label="[^"]+"/);
    expect(html).toMatch(/<canvas[^>]*tabindex="0"/);
    // scrollable evidence panel is keyboard-focusable
    expect(html).toMatch(/<aside[^>]*id="evidence"[^>]*tabindex="0"/);
    expect(html).toMatch(/<aside[^>]*aria-live="polite"/);
  });

  test("tabs expose pressed state and live regions exist", () => {
    expect(html).toMatch(/<button data-tab="explore" aria-pressed="true"/);
    expect(html).toMatch(/<button data-tab="compare" aria-pressed="false"/);
    expect(html).toContain('role="status"');
    expect(js).toContain("setAttribute(\"aria-pressed\"");
    // 2D svg has an img role + accessible name
    expect(js).toMatch(/role="img"[^>]*aria-label="[^"]+"/);
  });

  test("visible focus styles and keyboard handlers exist", () => {
    expect(css).toContain(":focus-visible");
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus\)/);
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Escape"]) {
      expect(js).toContain(key);
    }
    expect(js).toContain('e.key === " " || e.code === "Space"');
    // no positive tabindex anywhere (keeps DOM order)
    expect(html).not.toMatch(/tabindex="[1-9]/);
  });

  test("reduced motion is honored in CSS and JS", () => {
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(js).toContain('matchMedia("(prefers-reduced-motion: reduce)")');
    expect(js).toContain("reduceMotion.addEventListener(\"change\"");
    // starts paused when reduced motion is requested
    expect(js).toMatch(/if\s*\(reduceMotion\.matches\)\s*\{\s*state\.motionEnabled\s*=\s*false/);
  });

  test("text contrast meets 4.5:1 (normal text) across the palette", () => {
    const bg = cssVar("bg");
    const panel = cssVar("panel");
    const panel2 = cssVar("panel-2");
    const text = cssVar("text");
    const muted = cssVar("muted");
    const blue = cssVar("blue");
    const green = cssVar("green");
    const amber = cssVar("amber");
    const focus = cssVar("focus");
    const pairs: Array<[string, string, string]> = [
      ["text on bg", text, bg],
      ["text on panel", text, panel],
      ["text on panel-2", text, panel2],
      ["muted on bg", muted, bg],
      ["muted on panel", muted, panel],
      ["muted on panel-2", muted, panel2],
      ["pressed button text on blue", "#0a1928", blue],
      ["blue on panel", blue, panel],
      ["green on panel", green, panel],
      ["amber on panel", amber, panel],
      ["amber on notice background", amber, "#2b2317"],
      ["focus ring on panel", focus, panel],
    ];
    for (const [name, fg, b] of pairs) {
      const r = contrast(fg, b);
      if (r < 4.5) throw new Error(`contrast below 4.5:1 — ${name}: ${r.toFixed(2)}`);
      expect(r).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("tables expose header semantics and the compare matrix uses row headers", () => {
    expect(html).toContain("<thead>");
    expect(html).toMatch(/<th\b/);
    expect(js).toContain('scope="row"');
    expect(html).toContain('aria-label="Selected item evidence"');
  });

  test("page supports text zoom and narrow reflow", () => {
    expect(cssFlat).toContain("html { font-size: 100%; }");
    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain("@media (max-width: 900px)");
    expect(css).toContain("grid-template-columns: 1fr");
  });
});
