/**
 * Canvas-aware accessibility baseline — template test.
 *
 * Runs with `bun test` (root tests/unit shim) and inside a scaffolded project
 * via its test-runner `root-unit` suite. It proves the DOM-shell invariants an
 * automated check can reach and the behaviour of the shared helper. It does not
 * and cannot inspect canvas pixels; docs/accessibility.md lists those manual
 * checks with reasons.
 */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditProjectShells, auditApp } from "../../scripts/co-game/a11y-baseline";
import * as pacmanA11y from "../../projects/pacman/src/a11y";
import * as donkeyKongA11y from "../../projects/donkey-kong/src/a11y";
import * as bubbleBobbleA11y from "../../projects/bubble-bobble/src/a11y";
import * as portalA11y from "../../projects/portal/src/a11y";

const APPS = ["bubble-bobble", "donkey-kong", "pacman", "portal"];
const HELPERS = { pacman: pacmanA11y, "donkey-kong": donkeyKongA11y, "bubble-bobble": bubbleBobbleA11y, portal: portalA11y };

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cogame-a11y-"));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

// ── Fake DOM pieces (the helper is dependency-free by design) ──────────────

function fakeTarget() {
  const writes: string[] = [];
  const attributes = new Map<string, string>();
  let value: string | null = "";
  return {
    writes,
    attributes,
    get textContent() {
      return value;
    },
    set textContent(next: string | null) {
      value = next;
      writes.push(next ?? "");
    },
    setAttribute(name: string, next: string) {
      attributes.set(name, next);
    },
  };
}

function fakeCanvas(initial: Record<string, string> = {}) {
  const attributes = new Map(Object.entries(initial));
  return {
    attributes,
    getAttribute(name: string) {
      return attributes.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      attributes.set(name, value);
    },
  };
}

// ── Shared helper behaviour (identical in all four apps) ───────────────────

describe("shared a11y helper", () => {
  test("createAnnouncer writes textContent into the live region", () => {
    const target = fakeTarget();
    pacmanA11y.createAnnouncer(target).announce("Game paused.");
    expect(target.writes).toEqual(["Game paused."]);
    expect(target.textContent).toBe("Game paused.");
  });

  test("repeating a message clears first so a screen reader re-announces it", () => {
    const target = fakeTarget();
    const announcer = pacmanA11y.createAnnouncer(target);
    announcer.announce("Game paused.");
    announcer.announce("Game paused.");
    expect(target.writes).toEqual(["Game paused.", "", "Game paused."]);
  });

  test("politeness maps to the region's aria-live and defaults to polite", () => {
    const target = fakeTarget();
    const announcer = pacmanA11y.createAnnouncer(target);
    announcer.announce("Score 100");
    expect(target.attributes.get("aria-live")).toBe("polite");
    announcer.announce("Game over", "assertive");
    expect(target.attributes.get("aria-live")).toBe("assertive");
  });

  test("a missing live region is a no-op instead of a crash", () => {
    expect(() => pacmanA11y.createAnnouncer(null).announce("hello")).not.toThrow();
    expect(() => pacmanA11y.createAnnouncer(undefined).announce("hello")).not.toThrow();
  });

  test("announcerFromDocument resolves the element by the declared id", () => {
    const target = fakeTarget();
    const doc = {
      getElementById(id: string) {
        return id === pacmanA11y.ANNOUNCER_ID ? target : null;
      },
    };
    pacmanA11y.announcerFromDocument(doc).announce("Starting Pac-Man.");
    expect(target.textContent).toBe("Starting Pac-Man.");
  });

  test("prefersReducedMotion reads matchMedia and fails closed without it", () => {
    let queried = "";
    const reduce = (matches: boolean) => ({
      matchMedia(query: string) {
        queried = query;
        return { matches };
      },
    });
    expect(pacmanA11y.prefersReducedMotion(reduce(true))).toBe(true);
    expect(queried).toBe("(prefers-reduced-motion: reduce)");
    expect(pacmanA11y.prefersReducedMotion(reduce(false))).toBe(false);
    expect(pacmanA11y.prefersReducedMotion({})).toBe(false);
    expect(
      pacmanA11y.prefersReducedMotion({
        matchMedia() {
          throw new Error("denied");
        },
      }),
    ).toBe(false);
  });

  test("initCanvasA11y applies name, focus, instructions, and motion state", () => {
    const canvas = fakeCanvas();
    pacmanA11y.initCanvasA11y(canvas, { label: "Pac-Man game board", instructionsId: "game-instructions" });
    expect(canvas.getAttribute("role")).toBe("application");
    expect(canvas.getAttribute("aria-label")).toBe("Pac-Man game board");
    expect(canvas.getAttribute("tabindex")).toBe("0");
    expect(canvas.getAttribute("aria-describedby")).toBe("game-instructions");
    expect(canvas.getAttribute("data-reduced-motion")).toBe("false");
  });

  test("initCanvasA11y preserves authored values and records reduced motion", () => {
    const canvas = fakeCanvas({ role: "img", "aria-label": "Authored label" });
    pacmanA11y.initCanvasA11y(canvas, {
      label: "Ignored fallback",
      win: { matchMedia: () => ({ matches: true }) },
    });
    expect(canvas.getAttribute("role")).toBe("img");
    expect(canvas.getAttribute("aria-label")).toBe("Authored label");
    expect(canvas.getAttribute("data-reduced-motion")).toBe("true");
  });

  test("the four app copies are byte-identical (drift guard)", () => {
    const root = join(import.meta.dir, "..", "..", "projects");
    const bodies = APPS.filter((app) => existsSync(join(root, app, "src", "a11y.ts"))).map((app) =>
      readFileSync(join(root, app, "src", "a11y.ts"), "utf-8"),
    );
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    for (const body of bodies.slice(1)) expect(body).toBe(bodies[0]);
  });

  test("every app copy behaves the same on the same input", () => {
    for (const app of APPS) {
      const helper = HELPERS[app as keyof typeof HELPERS];
      const target = fakeTarget();
      helper.createAnnouncer(target).announce("Stage clear.", "polite");
      expect(target.writes).toEqual(["Stage clear."]);
    }
  });
});

// ── Template shell invariants ───────────────────────────────────────────────

describe("co-game template shell baseline", () => {
  const projectsDir = join(import.meta.dir, "..", "..", "projects");

  test("discovers the four reference apps", () => {
    const result = auditProjectShells(projectsDir);
    for (const app of APPS) expect(result.projects).toContain(app);
  });

  test("the template's shells carry no findings", () => {
    const result = auditProjectShells(projectsDir);
    expect(result.findings).toEqual([]);
  });

  test("game shells expose an accessible canvas and a live region", () => {
    for (const app of ["pacman", "donkey-kong", "bubble-bobble"]) {
      if (!existsSync(join(projectsDir, app, "index.html"))) continue;
      const html = readFileSync(join(projectsDir, app, "index.html"), "utf-8");
      expect(html).toContain('lang="en"');
      expect(html).toMatch(/<canvas[\s\S]*?tabindex="0"/);
      expect(html).toMatch(/aria-label="[^"]+"/);
      expect(html).toContain('aria-describedby="game-instructions"');
      expect(html).toContain('id="game-instructions"');
      expect(html).toMatch(/id="a11y-announcer"[^>]*role="status"[^>]*aria-live="polite"/);
    }
  });

  test("the portal uses native buttons and an announcer", () => {
    const html = readFileSync(join(projectsDir, "portal", "index.html"), "utf-8");
    expect(html).toContain('id="a11y-announcer"');
    const card = readFileSync(join(projectsDir, "portal", "src", "components", "GameCard.ts"), "utf-8");
    expect(card).toContain("createElement('button')");
  });
});

// ── The audit is not vacuous: a broken shell must fail ─────────────────────

describe("baseline audit detects regressions", () => {
  function writeApp(dir: string, html: string, helper = "export const x = 1;\n") {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "index.html"), html, "utf-8");
    writeFileSync(join(dir, "src", "a11y.ts"), helper, "utf-8");
    writeFileSync(join(dir, "src", "main.ts"), "export {};\n", "utf-8");
  }

  test("a shell missing lang, canvas semantics, and the live region reports each rule", () => {
    const root = makeTempDir();
    writeApp(
      join(root, "broken"),
      `<!doctype html><html><head><title>Broken</title></head><body><canvas id="c"></canvas></body></html>`,
    );
    const rules = auditApp("broken", join(root, "broken")).map((f) => f.rule);
    expect(rules).toContain("shell.lang");
    expect(rules).toContain("shell.viewport");
    expect(rules).toContain("a11y.announcer");
    expect(rules).toContain("canvas.tabindex");
    expect(rules).toContain("canvas.role");
    expect(rules).toContain("canvas.label");
    expect(rules).toContain("style.missing");
    expect(rules).toContain("a11y.helper-export");
  });

  test("helper drift between apps is reported", () => {
    const root = makeTempDir();
    const shell = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>T</title></head><body><canvas id="c" tabindex="0" role="application" aria-label="T" aria-describedby="game-instructions"></canvas><p id="game-instructions">x</p><div id="a11y-announcer" role="status" aria-live="polite" class="sr-only"></div></body></html>`;
    writeApp(join(root, "a"), shell, "export function initCanvasA11y() {}\nexport function createAnnouncer() {}\nexport function prefersReducedMotion() {}\n");
    writeApp(join(root, "b"), shell, "export function initCanvasA11y() {}\nexport function createAnnouncer() {}\nexport function prefersReducedMotion() {}\n// drift\n");
    const findings = auditProjectShells(root).findings;
    expect(findings.some((f) => f.rule === "a11y.helper-parity")).toBe(true);
  });

  test("a missing projects directory is a finding, not a silent pass", () => {
    const result = auditProjectShells(join(makeTempDir(), "nope"));
    expect(result.findings.map((f) => f.rule)).toContain("projects.missing");
  });
});
