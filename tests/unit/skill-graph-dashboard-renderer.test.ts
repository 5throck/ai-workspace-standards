import { test, expect, describe } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ── Phase 4 rendering baseline: raw WebGL with Canvas 2D fallback (F) ────────

const UI = join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-ui");
const html = readFileSync(join(UI, "index.html"), "utf-8");
const css = readFileSync(join(UI, "app.css"), "utf-8");
const cssFlat = css.replace(/\s+/g, " ");
const js = readFileSync(join(UI, "app.js"), "utf-8");

describe("WebGL rendering baseline with Canvas 2D fallback (F)", () => {
  test("markup provides a WebGL canvas + label overlay stacked over the 2D fallback", () => {
    expect(html).toContain('id="sphere-gl"');
    expect(html).toContain('id="sphere-labels"');
    expect(html).toMatch(/<canvas id="sphere-gl"[^>]*aria-hidden="true"/);
    expect(cssFlat).toContain("#sphere-gl, #sphere-labels");
    expect(css).toContain("pointer-events: none");
  });

  test("renderer selection: WebGL when available, Canvas 2D fallback, ?renderer=2d override", () => {
    expect(js).toContain('getContext("webgl"');
    expect(js).toContain('new URLSearchParams(location.search).get("renderer")');
    expect(js).toMatch(/override !== "2d"/);
    expect(js).toContain('state.renderer = glRenderer ? "webgl" : "canvas2d"');
    expect(js).toContain("function drawWebGL()");
    expect(js).toContain("function draw2D()");
    expect(js).toMatch(/function draw\(\) \{\s*if \(state\.renderer === "webgl" && glRenderer\) return drawWebGL\(\);\s*return draw2D\(\);/);
    // the legend states which renderer is active (no silent fallback)
    expect(js).toContain('T("legend.renderer", { renderer: rendererName })');
  });

  test("WebGL path shares the projection and depth-cue rules with Canvas 2D", () => {
    expect(js).toContain("gl_PointSize");
    expect(js).toContain("gl.POINTS");
    expect(js).toContain("gl.LINES");
    // same projection helper + depth-cued radius/alpha formula
    expect(js).toContain("projectPoint(v, w, h, r, cam)");
    expect(js).toContain("(0.75 + 0.5 * ((n.z + 1) / 2))");
    expect(js).toContain("0.5 + 0.42 * ((n.z + 1) / 2)");
    // focus edges + arrowheads + edge count labels are drawn in the WebGL path
    expect(js).toContain("edgeLabels.push");
    expect(js).toContain("drawLabelsOverlay");
  });

  test("benchmark hooks exist for orbit frame cost and warmed selection latency", () => {
    expect(js).toContain("window.__bench = function");
    expect(js).toContain("window.__benchSelect = async function");
    expect(js).toContain("medianMs");
    expect(js).toContain("p95Ms");
    expect(js).toContain("estimatedFps");
  });

  test("benchmark hooks are gated behind the explicit bench=1 opt-in flag", () => {
    // helper checks both location.search and the hash query string
    expect(js).toContain('new URLSearchParams(location.search).get("bench") === "1"');
    expect(js).toContain('new URLSearchParams(hashQuery).get("bench") === "1"');
    // both globals are installed only inside the benchEnabled() branch, so
    // normal pages never expose debug globals
    expect(js).toMatch(/if \(benchEnabled\(\)\) \{\s*window\.__bench = function/);
    const gated = js.slice(js.indexOf("if (benchEnabled()) {"));
    expect(gated).toContain("window.__bench = function");
    expect(gated).toContain("window.__benchSelect = async function");
    // no top-level unconditional assignment remains
    const beforeGate = js.slice(0, js.indexOf("if (benchEnabled()) {"));
    expect(beforeGate).not.toContain("window.__bench = function");
    expect(beforeGate).not.toContain("window.__benchSelect = async function");
  });
});
