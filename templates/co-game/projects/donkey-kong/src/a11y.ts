/**
 * Shared accessibility helpers for the co-game app shells.
 *
 * Delivered to every app under `projects/<app>/src/a11y.ts`. The file is
 * intentionally dependency-free and identical across apps; the template's
 * `scripts/co-game/a11y-baseline.ts` audit fails when the copies drift.
 *
 * Design: docs/designs/2026-12-08-co-game-canvas-a11y-baseline-design.md
 */

/** Id of the visually hidden live region declared in every app's index.html. */
export const ANNOUNCER_ID = "a11y-announcer";

/** Minimal shape of the live region; lets tests use a plain object. */
export interface AnnouncerTarget {
  textContent: string | null;
  setAttribute?: (name: string, value: string) => void;
}

export type Politeness = "polite" | "assertive";

export interface Announcer {
  announce(message: string, politeness?: Politeness): void;
}

/**
 * Wrap a live-region element in an announcer.
 *
 * A screen reader ignores a repeated identical string, so a message equal to
 * the previous one is cleared first. That keeps state re-entry (pause → play
 * → pause) audible without polling or timers.
 */
export function createAnnouncer(target: AnnouncerTarget | null | undefined): Announcer {
  let lastMessage = "";
  return {
    announce(message: string, politeness: Politeness = "polite"): void {
      if (!target) return;
      target.setAttribute?.("aria-live", politeness);
      if (message === lastMessage) target.textContent = "";
      target.textContent = message;
      lastMessage = message;
    },
  };
}

/** Resolve the announcer from the element the shell declares. */
export function announcerFromDocument(doc: {
  getElementById(id: string): AnnouncerTarget | null;
}): Announcer {
  return createAnnouncer(doc.getElementById(ANNOUNCER_ID));
}

export interface MatchMediaWindow {
  matchMedia?: (query: string) => { matches: boolean };
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Read the user's reduced-motion preference; false when matchMedia is unavailable. */
export function prefersReducedMotion(win?: MatchMediaWindow): boolean {
  const source =
    win ??
    (typeof globalThis !== "undefined" && typeof (globalThis as MatchMediaWindow).matchMedia === "function"
      ? (globalThis as MatchMediaWindow)
      : undefined);
  if (!source?.matchMedia) return false;
  try {
    return Boolean(source.matchMedia(REDUCED_MOTION_QUERY).matches);
  } catch {
    return false;
  }
}

/** Minimal shape of a canvas element; lets tests use a plain object. */
export interface CanvasLike {
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

export interface CanvasA11yOptions {
  /** Accessible name announced when the canvas receives focus. */
  label: string;
  /** Id of the on-screen (visually hidden) control instructions. */
  instructionsId?: string;
  /** Inject the window in tests; defaults to globalThis. */
  win?: MatchMediaWindow;
}

/**
 * Give the game canvas an accessible name, keyboard focus, and instructions.
 *
 * The attributes are also authored in index.html so they exist before JS runs;
 * this keeps dynamically created canvases (and apps that forget the markup)
 * consistent, and records the reduced-motion preference for game code.
 */
export function initCanvasA11y(canvas: CanvasLike, options: CanvasA11yOptions): void {
  if (!canvas.getAttribute("role")) canvas.setAttribute("role", "application");
  if (!canvas.getAttribute("aria-label")) canvas.setAttribute("aria-label", options.label);
  canvas.setAttribute("tabindex", "0");
  if (options.instructionsId && !canvas.getAttribute("aria-describedby")) {
    canvas.setAttribute("aria-describedby", options.instructionsId);
  }
  canvas.setAttribute("data-reduced-motion", prefersReducedMotion(options.win) ? "true" : "false");
}
