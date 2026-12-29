// Workspace action icon set (visual-usability design §Workspace action icons).
//
// The scoped composer/topbar/account controls previously used text glyphs (emoji, ◐, ⎋).
// This is a small LOCAL set of outline pictograms on one 24px grid with one stroke weight
// and `currentColor` so the icon follows the button's themed text colour (and therefore
// the button's measured contrast in both themes). The artwork is decorative: it is
// hidden from assistive technology and not focusable — the native button keeps its
// localized accessible name (and, where a state exists, aria-pressed).

const SVG_NS = "http://www.w3.org/2000/svg";

/** One entry per pictogram: path data on a 0 0 24 24 viewBox, stroke-only. */
const ICON_PATHS = Object.freeze({
  // Attach files
  paperclip: [
    "M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48",
  ],
  // Voice conversation (waveform)
  waveform: ["M3 10v4", "M7 7v10", "M11 4v16", "M15 7v10", "M19 10v4"],
  // Theme: light (sun)
  sun: [
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
    "M12 2v2",
    "M12 20v2",
    "M4.93 4.93l1.41 1.41",
    "M17.66 17.66l1.41 1.41",
    "M2 12h2",
    "M20 12h2",
    "M4.93 19.07l1.41-1.41",
    "M17.66 6.34l1.41-1.41",
  ],
  // Theme: dark (moon)
  moon: ["M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"],
  // Sign out
  logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "M16 17l5-5-5-5", "M21 12H9"],
});

/** The names available to actionIcon(). */
export const ACTION_ICON_NAMES = Object.freeze(Object.keys(ICON_PATHS));

/** Build a decorative outline pictogram element for a native button. */
export function actionIcon(name, className = "ws-icon") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", className);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of ICON_PATHS[name] ?? []) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
