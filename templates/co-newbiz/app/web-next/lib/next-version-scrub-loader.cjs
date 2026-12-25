"use strict";

// @version 1.0.0
//
// Turbopack loader that scrubs exact framework version literals from bundled
// client modules (FIND-0018, design 2026-12-19-web-assessment-final-residuals
// §2). Exact Next.js / React versions are replaced with the neutral
// placeholder 0.0.0 uniformly across every file the rule matches, so symbol
// keys built from the version stay consistent between chunks.
//
// The versions to scrub are passed through loader options by next.config.ts
// (loader-runner's fs support is limited, so the loader does no file I/O).

const PLACEHOLDER = "0.0.0";

function normalizeVersions(input) {
  const list = Array.isArray(input) ? input : input ? [input] : [];
  const out = [];
  for (const raw of list) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value || value === PLACEHOLDER) continue;
    if (!out.includes(value)) out.push(value);
  }
  // Longest first so a shorter version cannot partially replace a longer one.
  return out.sort((a, b) => b.length - a.length);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace exact framework version literals with the placeholder. Only a
 * standalone version token is matched (not a substring of a larger number or
 * identifier), so unrelated numbers and strings are preserved while every
 * occurrence — `const version = "16.5.1"`, `window.next={version:"16.5.1"}`,
 * `@next/...@16.5.1`, or an error-message mention — becomes 0.0.0 uniformly.
 * Idempotent: after replacement the version literal no longer occurs.
 */
function scrubVersions(text, versions, placeholder = PLACEHOLDER) {
  let out = String(text);
  for (const version of normalizeVersions(versions)) {
    const escaped = escapeRegExp(version);
    const token = new RegExp(`(^|[^0-9A-Za-z._-])${escaped}(?![0-9A-Za-z._-])`, "g");
    out = out.replace(token, `$1${placeholder}`);
  }
  return out;
}

function nextVersionScrubLoader(source) {
  const options =
    typeof this?.getOptions === "function"
      ? this.getOptions() || {}
      : this?.query && typeof this.query === "object"
        ? this.query
        : {};
  const versions =
    options.versions ??
    [
      options.nextVersion,
      options.reactVersion,
      ...(Array.isArray(options.extraVersions) ? options.extraVersions : []),
    ].filter(Boolean);
  return scrubVersions(
    typeof source === "string" ? source : String(source),
    versions,
    options.placeholder || PLACEHOLDER,
  );
}

nextVersionScrubLoader.PLACEHOLDER = PLACEHOLDER;
nextVersionScrubLoader.normalizeVersions = normalizeVersions;
nextVersionScrubLoader.scrubVersions = scrubVersions;

module.exports = nextVersionScrubLoader;
