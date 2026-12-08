#!/usr/bin/env bun
/**
 * Canvas-aware accessibility baseline for co-game apps.
 *
 * What this can and cannot prove (stated here so no caller over-claims):
 *   - It DOES check the DOM shell an automated browser audit can reach: document
 *     language, viewport, title, canvas role/name/focus, the ARIA live region,
 *     visible focus, reduced-motion CSS, keyboard bindings in source, and the
 *     wiring that writes to the live region.
 *   - It DOES enforce that the a11y helper delivered to each app is identical.
 *   - It CANNOT see inside <canvas>. Sprite contrast, HUD text drawn by game
 *     code, and flashing are outside an automated DOM check. Those remain manual
 *     checks in docs/accessibility.md.
 *
 * @version 1.0.0
 * Usage:
 *   bun scripts/co-game/a11y-baseline.ts [--root <dir>] [--projects <dir>] [--json]
 *   --root      instance root, default process.cwd()
 *   --projects  projects directory relative to root, default "projects"
 *   --json      machine-readable output
 * Exit codes: 0 = no findings, 1 = findings.
 * @module a11y-baseline
 */

import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";

export interface A11yFinding {
  project: string;
  rule: string;
  detail: string;
}

export interface A11yAuditResult {
  projects: string[];
  findings: A11yFinding[];
}

const ANNOUNCER_ID = "a11y-announcer";
const INSTRUCTIONS_ID = "game-instructions";
const REQUIRED_HELPER_EXPORTS = ["initCanvasA11y", "createAnnouncer", "prefersReducedMotion"];

function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf-8") : null;
}

function listTsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Extract the first tag whose opening text matches `pattern`. */
function firstTag(html: string, pattern: RegExp): string | null {
  const match = html.match(pattern);
  return match ? match[0] : null;
}

function attr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*"([^"]*)"`);
  const match = tag.match(re);
  return match ? match[1].trim() : null;
}

function hasElementId(html: string, id: string): boolean {
  return new RegExp(`\\bid\\s*=\\s*"${id}"`).test(html);
}

function finding(project: string, rule: string, detail: string): A11yFinding {
  return { project, rule, detail };
}

/** Audit one app directory. `isPortal` selects the no-canvas shell rules. */
export function auditApp(project: string, dir: string): A11yFinding[] {
  const findings: A11yFinding[] = [];
  const indexPath = join(dir, "index.html");
  const html = readIfExists(indexPath);
  if (html === null) {
    return [finding(project, "shell.index-missing", "index.html is required")];
  }

  // ── Document shell ──
  const htmlTag = firstTag(html, /<html\b[^>]*>/i);
  const lang = htmlTag ? attr(htmlTag, "lang") : null;
  if (!lang) findings.push(finding(project, "shell.lang", "html element must declare a non-empty lang"));
  if (!/<meta\s+name\s*=\s*"viewport"/i.test(html)) {
    findings.push(finding(project, "shell.viewport", "missing viewport meta tag"));
  }
  const title = firstTag(html, /<title>[\s\S]*?<\/title>/i);
  if (!title || !title.replace(/<\/?title>/gi, "").trim()) {
    findings.push(finding(project, "shell.title", "missing non-empty <title>"));
  }

  // ── Live region (every app, including the portal) ──
  const announcerTag = firstTag(html, new RegExp(`<[^>]*\\bid\\s*=\\s*"${ANNOUNCER_ID}"[^>]*>`, "i"));
  if (!announcerTag) {
    findings.push(finding(project, "a11y.announcer", `missing #${ANNOUNCER_ID} live region`));
  } else {
    if (attr(announcerTag, "role") !== "status") {
      findings.push(finding(project, "a11y.announcer-role", `#${ANNOUNCER_ID} must carry role="status"`));
    }
    const live = attr(announcerTag, "aria-live");
    if (live !== "polite" && live !== "assertive") {
      findings.push(finding(project, "a11y.announcer-live", `#${ANNOUNCER_ID} must carry aria-live`));
    }
    if (!/\bclass\s*=\s*"[^"]*\bsr-only\b[^"]*"/i.test(announcerTag)) {
      findings.push(finding(project, "a11y.announcer-hidden", `#${ANNOUNCER_ID} must be visually hidden (.sr-only)`));
    }
  }

  // ── Stylesheet: hidden helper, visible focus, reduced motion ──
  const cssPath = join(dir, "src", "style.css");
  const css = readIfExists(cssPath);
  if (css === null) {
    findings.push(finding(project, "style.missing", "src/style.css is required"));
  } else {
    if (!/\.sr-only\b/.test(css)) {
      findings.push(finding(project, "style.sr-only", "src/style.css must define .sr-only"));
    }
    if (!/:focus-visible\b/.test(css)) {
      findings.push(finding(project, "style.focus-visible", "src/style.css must define a :focus-visible ring"));
    }
    if (!/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/.test(css)) {
      findings.push(
        finding(project, "style.reduced-motion", "src/style.css must carry a prefers-reduced-motion block"),
      );
    }
  }

  // ── Shared helper ──
  const helperPath = join(dir, "src", "a11y.ts");
  const helper = readIfExists(helperPath);
  if (helper === null) {
    findings.push(finding(project, "a11y.helper-missing", "src/a11y.ts is required"));
  } else {
    for (const name of REQUIRED_HELPER_EXPORTS) {
      if (!new RegExp(`export\\s+(function|const)\\s+${name}\\b`).test(helper)) {
        findings.push(finding(project, "a11y.helper-export", `src/a11y.ts must export ${name}`));
      }
    }
  }

  const mainPath = join(dir, "src", "main.ts");
  const main = readIfExists(mainPath) ?? "";
  if (!/from\s+['"]\.\/a11y['"]/.test(main)) {
    findings.push(finding(project, "a11y.helper-unused", "src/main.ts must import the shared a11y helper"));
  }

  const canvasTag = firstTag(html, /<canvas\b[^>]*>/i);

  if (canvasTag) {
    // ── Game shell ──
    if (attr(canvasTag, "tabindex") !== "0") {
      findings.push(finding(project, "canvas.tabindex", "canvas must be keyboard focusable (tabindex=\"0\")"));
    }
    if (attr(canvasTag, "role") !== "application") {
      findings.push(finding(project, "canvas.role", "interactive canvas must carry role=\"application\""));
    }
    const label = attr(canvasTag, "aria-label");
    if (!label) {
      findings.push(finding(project, "canvas.label", "canvas must carry a non-empty aria-label"));
    }
    const describedBy = attr(canvasTag, "aria-describedby");
    if (describedBy !== INSTRUCTIONS_ID) {
      findings.push(
        finding(project, "canvas.instructions", `canvas must reference #${INSTRUCTIONS_ID} via aria-describedby`),
      );
    } else if (!hasElementId(html, INSTRUCTIONS_ID)) {
      findings.push(finding(project, "canvas.instructions-missing", `#${INSTRUCTIONS_ID} element is missing`));
    }
    if (!/initCanvasA11y\s*\(/.test(main)) {
      findings.push(finding(project, "canvas.helper-call", "src/main.ts must call initCanvasA11y(canvas, …)"));
    }
    const sources = listTsFiles(join(dir, "src"));
    const hasKeyboard = sources.some((file) => /addEventListener\(\s*['"]keydown['"]/.test(readFileSync(file, "utf-8")));
    if (!hasKeyboard) {
      findings.push(finding(project, "keyboard.binding", "no keydown listener found in src/**/*.ts"));
    }
  } else {
    // ── Portal shell ──
    const sources = listTsFiles(join(dir, "src"));
    const hasNativeButton = sources.some((file) => /createElement\(\s*['"]button['"]\s*\)/.test(readFileSync(file, "utf-8")));
    if (!hasNativeButton) {
      findings.push(finding(project, "portal.native-button", "portal controls must be native <button> elements"));
    }
    const viewerPath = join(dir, "src", "components", "GameViewer.ts");
    const viewer = readIfExists(viewerPath) ?? "";
    if (!/frame\.title\s*=|setAttribute\(\s*['"]title['"]/.test(viewer)) {
      findings.push(finding(project, "portal.iframe-title", "game iframe must carry a title"));
    }
    if (!/announce\s*\(/.test(main)) {
      findings.push(finding(project, "portal.announce", "portal must announce launch and return through the live region"));
    }
  }

  // ── Live region must actually be written to (not decorative) ──
  if (helper !== null) {
    const sources = listTsFiles(join(dir, "src"));
    const writesLiveRegion = sources.some((file) => /\.announce\s*\(|announce\s*\(/.test(readFileSync(file, "utf-8")));
    if (!writesLiveRegion) {
      findings.push(
        finding(project, "a11y.announcer-unused", "no src/**/*.ts file calls announce(…) — the live region is decorative"),
      );
    }
  }

  return findings;
}

/** Audit every app under `projectsDir`; enforce helper parity across apps. */
export function auditProjectShells(projectsDir: string): A11yAuditResult {
  if (!existsSync(projectsDir)) {
    return {
      projects: [],
      findings: [finding("(root)", "projects.missing", `projects directory not found: ${projectsDir}`)],
    };
  }

  const projects = readdirSync(projectsDir)
    .filter((name) => {
      const full = join(projectsDir, name);
      return statSync(full).isDirectory() && existsSync(join(full, "index.html"));
    })
    .sort();

  const findings: A11yFinding[] = [];
  const helperBodies: Array<{ project: string; body: string }> = [];

  for (const project of projects) {
    const dir = join(projectsDir, project);
    findings.push(...auditApp(project, dir));
    const helper = readIfExists(join(dir, "src", "a11y.ts"));
    if (helper !== null) helperBodies.push({ project, body: helper });
  }

  if (helperBodies.length > 0) {
    const reference = helperBodies[0];
    for (const copy of helperBodies.slice(1)) {
      if (copy.body !== reference.body) {
        findings.push(
          finding(
            copy.project,
            "a11y.helper-parity",
            `src/a11y.ts differs from ${reference.project}/src/a11y.ts; edit every copy identically`,
          ),
        );
      }
    }
  }

  return { projects, findings };
}

// ── CLI ──────────────────────────────────────────────────────────────────────
function main(argv: string[]): number {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const root = resolve(get("--root") ?? process.cwd());
  const projectsDir = resolve(root, get("--projects") ?? "projects");
  const json = argv.includes("--json");

  const result = auditProjectShells(projectsDir);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Canvas a11y baseline — ${result.projects.length} app(s) under ${projectsDir}`);
    for (const f of result.findings) {
      console.log(`  ✗ ${f.project}: [${f.rule}] ${f.detail}`);
    }
    if (result.findings.length === 0) console.log("  ✓ shell baseline clean");
    console.log(
      `\n${result.findings.length === 0 ? "PASS" : "FAIL"} — ${result.findings.length} finding(s). ` +
        "Canvas pixels, HUD contrast, and flashing remain manual checks (docs/accessibility.md).",
    );
  }
  return result.findings.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
