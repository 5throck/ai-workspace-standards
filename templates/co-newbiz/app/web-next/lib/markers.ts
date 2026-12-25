// Output marker tokens (ADR-0230 / design 2026-12-16-llm-output-locale §6.4).
//
// Prompts instruct the model to emit stable machine tokens instead of Korean
// marker prose. The catalogs render the token (`common.markers.<code>`), and
// the helpers below accept BOTH the token and any catalog value of that marker
// in any locale so stored legacy Korean keeps working unchanged.
//
// `renderMarkers(text, t)` is the UI helper: tokens/catalog values become a
// marker chip; surrounding prose is returned as-is. The translator is the root
// next-intl translator (`useTranslations()`), so the lookup key is the full
// dotted key `common.markers.<code>`.
import { createElement, Fragment, type ReactNode } from "react";
import ko from "../locales/ko.json";
import en from "../locales/en.json";

export const MARKER_CODES = ["needs_verification", "estimate_needs_verification", "insufficient_evidence"] as const;
export type MarkerCode = (typeof MARKER_CODES)[number];

export const MARKER_TOKENS: Record<MarkerCode, string> = {
  needs_verification: "[[needs_verification]]",
  estimate_needs_verification: "[[estimate_needs_verification]]",
  insufficient_evidence: "[[insufficient_evidence]]",
};

type Catalog = { common?: { markers?: Partial<Record<MarkerCode, string>> } };
const CATALOGS: readonly Catalog[] = [ko as Catalog, en as Catalog];

function catalogValue(code: MarkerCode, catalog: Catalog): string | undefined {
  const value = catalog.common?.markers?.[code];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The token for a marker code. */
export function markerToken(code: MarkerCode): string {
  return MARKER_TOKENS[code];
}

/** Every accepted spelling of a marker: its token plus every catalog value in
 * every loaded locale. Tokens come first, catalog values longest-first so a
 * composite legacy literal wins over its substring. */
export function markerValues(code: MarkerCode): string[] {
  const values = new Set<string>([MARKER_TOKENS[code]]);
  for (const catalog of CATALOGS) {
    const v = catalogValue(code, catalog);
    if (v) values.add(v);
  }
  return [...values].filter(Boolean).sort((a, b) => b.length - a.length);
}

export function hasMarker(text: string, code: MarkerCode): boolean {
  if (typeof text !== "string" || text === "") return false;
  return markerValues(code).some((value) => text.includes(value));
}

export function isMarkerOnly(text: string, code: MarkerCode): boolean {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (trimmed === "") return false;
  return markerValues(code).some((value) => trimmed === value);
}

export function hasAnyMarker(text: string): boolean {
  return MARKER_CODES.some((code) => hasMarker(text, code));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Match every accepted spelling of every marker in one pass. Longer spellings
 * are listed first so a composite literal (`추정/검증 필요`) is not split into
 * a shorter marker match. */
function markerMatcher(): { re: RegExp; codeOf: Map<string, MarkerCode> } {
  const codeOf = new Map<string, MarkerCode>();
  const spellings: string[] = [];
  for (const code of MARKER_CODES) {
    for (const value of markerValues(code)) {
      if (!codeOf.has(value)) {
        codeOf.set(value, code);
        spellings.push(value);
      }
    }
  }
  spellings.sort((a, b) => b.length - a.length);
  const re = new RegExp(spellings.map(escapeRegExp).join("|"), "g");
  return { re, codeOf };
}

export type MarkerTranslator = (key: string) => string;

type MarkerSegment = { type: "text"; value: string } | { type: "marker"; code: MarkerCode | undefined; raw: string };

function markerLabel(code: MarkerCode | undefined, raw: string, t: MarkerTranslator): string {
  let label = code ? t(`common.markers.${code}`) : raw;
  // Tolerate a translator bound to the `common` namespace (markers.<code>).
  if (code && label === `common.markers.${code}`) {
    try {
      const namespaced = t(`markers.${code}`);
      if (namespaced && namespaced !== `markers.${code}`) label = namespaced;
    } catch {
      /* keep the full-key fallback */
    }
  }
  return label;
}

function splitMarkerSegments(text: string): MarkerSegment[] {
  const { re, codeOf } = markerMatcher();
  const out: MarkerSegment[] = [];
  let last = 0;
  let match: RegExpExecArray | null = re.exec(text);
  while (match !== null) {
    if (match.index > last) out.push({ type: "text", value: text.slice(last, match.index) });
    out.push({ type: "marker", code: codeOf.get(match[0]), raw: match[0] });
    last = match.index + match[0].length;
    match = re.exec(text);
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

/** Plain-text sibling of `renderMarkers` for non-JSX attributes (`title`,
 * `aria-label`), React keys, and ECharts options. Replaces every marker with
 * its localized catalog label; returns the input unchanged when none match. */
export function renderMarkersPlain(text: string, t: MarkerTranslator): string {
  if (typeof text !== "string" || text === "" || !hasAnyMarker(text)) return text;
  return splitMarkerSegments(text)
    .map((segment) => (segment.type === "text" ? segment.value : markerLabel(segment.code, segment.raw, t)))
    .join("");
}

/** UI helper: render marker tokens (and legacy catalog values) as marker chips,
 * keeping the surrounding text untouched. Returns the plain string when no
 * marker is present. */
export function renderMarkers(text: string, t: MarkerTranslator): ReactNode {
  if (typeof text !== "string" || text === "" || !hasAnyMarker(text)) return text;
  const out: ReactNode[] = [];
  let key = 0;
  for (const segment of splitMarkerSegments(text)) {
    if (segment.type === "text") {
      out.push(segment.value);
      continue;
    }
    out.push(
      createElement(
        "span",
        {
          key: `marker-${key++}`,
          className: "status-chip status-amber",
          "data-marker": segment.code ?? "unknown",
        },
        createElement("span", { "aria-hidden": "true" }, "⚠ "),
        markerLabel(segment.code, segment.raw, t),
      ),
    );
  }
  return createElement(Fragment, null, ...out);
}
