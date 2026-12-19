// Atlas UI preferences (2026-12-19 co-workspace UI design, §Browser architecture):
// one namespaced store for per-browser UI choices (theme, grouping, panel states).
// Design rules implemented here:
//   - preferences are NOT privileged content — they persist in localStorage;
//   - privileged content (drafts with private contents, caches keyed by principal) is
//     NEVER stored here — clearPrivate() is what a sign-out / entitlement loss calls;
//   - storage failures (private mode, quota) degrade silently to defaults.
// Pure and injectable: the storage is a parameter, so tests run without a browser.
// Unit-tested by tests/unit/co-workspace-ui-shell.test.ts.

/** Prefix under which every shell preference lives. */
export const PREF_PREFIX = "gwa.";

/**
 * Read a preference (string) or a default. Values are namespaced under gwa. so the
 * modular shell can never collide with — or silently reuse — the legacy app's gw-* keys.
 */
export function getPref(storage, key, fallback = "") {
  try {
    const v = storage.getItem(PREF_PREFIX + key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

/** Persist a preference; failures are non-fatal (private mode). */
export function setPref(storage, key, value) {
  try {
    storage.setItem(PREF_PREFIX + key, String(value));
  } catch {
    /* private mode / quota — the in-memory value still applies for this session */
  }
}

/**
 * Clear shell state on sign-out or entitlement loss (design: "Clear scoped caches, drafts
 * with private contents, object URLs and pending UI effects on sign-out"). UI preferences
 * survive (theme, grouping) — only session-scoped keys, marked gwa.sess.*, go. Returns the
 * list of removed keys (for tests/audit).
 */
export function clearPrivate(storage) {
  const removed = [];
  try {
    const doomed = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(PREF_PREFIX) && k.startsWith(PREF_PREFIX + "sess.")) doomed.push(k);
    }
    for (const k of doomed) {
      storage.removeItem(k);
      removed.push(k);
    }
  } catch {
    /* storage unavailable — nothing to clear */
  }
  return removed;
}

/** Resolve the initial theme: stored preference wins, else the OS preference, else dark. */
export function initialTheme(storage, prefersLight = false) {
  const stored = getPref(storage, "theme");
  if (stored === "light" || stored === "dark") return stored;
  return prefersLight ? "light" : "dark";
}

/** Apply the theme to a document root (the token sheet keys off data-theme). */
export function applyTheme(root, theme) {
  if (root) root.dataset.theme = theme;
}
