#!/usr/bin/env bun
/**
 * D3 browser preflight for the Office adapter's render axis.
 * @version 1.0.0
 *
 * Design: docs/designs/2026-11-11-officecli-adoption-design.md, D3.
 *
 * The screenshot/render axis is the pinned binary's ONLY external dependency:
 * on non-Windows hosts the render path is "html" — a headless Chrome-family
 * browser. The compatibility spike observed exactly this: the first render
 * spawned system-installed Google Chrome headless (Chrome-headless profile
 * directories appeared under ~/Library/Caches and ~/Library/Application
 * Support, no download messages; first render 6.09s, warm render 2.28s), and
 * the binary's own help documents diagram/HTML rendering as "via a headless
 * browser (Chrome/Chromium/Edge) when available" [Source: spike report §3.4].
 *
 * Detection method (documented per the adapter obligations): candidate
 * Chrome-family browser executables are probed at their well-known macOS app
 * bundle locations and on PATH. The first hit wins. An explicit override is
 * honored via OFFICECLI_BROWSER (absolute path) for non-standard installs.
 *
 * The preflight runs ONLY on render commands (screenshot / pptx-render). All
 * other paths — create/read/edit/merge/import/validate/view/dump — are a
 * browser-independent failure domain (D3 obligation 2) and never call into
 * this module.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

export interface DetectedBrowser {
  /** Human-readable browser family name (used in messages/JSON output). */
  browser: string;
  /** Absolute executable path that was found. */
  path: string;
}

/** Well-known macOS app-bundle executables (in probe order). */
const MACOS_CANDIDATES: Array<{ browser: string; path: string }> = [
  { browser: "Google Chrome", path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
  { browser: "Chromium", path: "/Applications/Chromium.app/Contents/MacOS/Chromium" },
  { browser: "Microsoft Edge", path: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" },
  { browser: "Brave Browser", path: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" },
  { browser: "Arc", path: "/Applications/Arc.app/Contents/MacOS/Arc" },
];

/** Chrome-family executable names probed on PATH (in probe order). */
const PATH_CANDIDATES = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "microsoft-edge",
  "microsoft-edge-stable",
  "chrome-headless-shell",
];

function whichOnPath(name: string): string | null {
  try {
    const proc = Bun.spawnSync({
      cmd: ["/usr/bin/which", name],
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
    });
    const out = proc.stdout.toString().trim();
    if (proc.exitCode === 0 && out.startsWith("/") && existsSync(out)) return out;
  } catch {
    // which unavailable — treat as not found
  }
  return null;
}

/**
 * Detect a chrome-family browser for the render axis (D3 preflight).
 * Returns the first hit, or null when none exists — callers MUST translate
 * null into a RenderDomainError directing to the view text/issues fallback.
 */
export function detectChromeFamilyBrowser(): DetectedBrowser | null {
  // Explicit override wins (documented escape hatch for non-standard installs).
  const override = process.env.OFFICECLI_BROWSER;
  if (override && existsSync(override)) {
    return { browser: "OFFICECLI_BROWSER override", path: override };
  }

  for (const c of MACOS_CANDIDATES) {
    if (existsSync(c.path)) return { browser: c.browser, path: c.path };
  }
  for (const name of PATH_CANDIDATES) {
    const p = whichOnPath(name);
    if (p) return { browser: name, path: p };
  }
  return null;
}

/** Shared remediation text for a failed render preflight (D3 obligation 3). */
export const RENDER_FALLBACK_REMEDIATION =
  "The screenshot/render axis depends on a system Chrome-family browser " +
  "(design D3). Install Google Chrome/Chromium/Edge, or set OFFICECLI_BROWSER " +
  "to an existing browser executable. Rendering is a SEPARATE failure domain: " +
  "use `view text` / `view issues` (adapter commands docx-read / view / " +
  "xlsx-read) as the browser-independent verification fallback — structural " +
  "gates survive without rendering.";
