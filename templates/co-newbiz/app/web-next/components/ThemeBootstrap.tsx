"use client";

import { useLayoutEffect } from "react";

// Keep this self-contained: the server inlines this function before the page
// paints, and the client runs the same function after a full React recovery.
export function restoreStoredTheme() {
  try {
    const theme = localStorage.getItem("cn-theme");
    if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
  } catch {
    // Storage may be unavailable; retain the default theme.
  }
}

export function ThemeBootstrap() {
  useLayoutEffect(restoreStoredTheme, []);
  if (typeof window !== "undefined") return null;
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the script is generated from the static function above
  return <script dangerouslySetInnerHTML={{ __html: `(${restoreStoredTheme.toString()})();` }} />;
}
