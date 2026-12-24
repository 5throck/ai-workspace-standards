// Client UI helpers that combine deterministic-prose rendering with marker
// chips (ADR-0230 / design 2026-12-16-llm-output-locale §6.4, §8).
//
// Deterministic catalog prose (`payload.*`) and model narrative can both carry
// marker tokens (`[[needs_verification]]`, `[[estimate_needs_verification]]`,
// `[[insufficient_evidence]]`) or their legacy catalog labels. These helpers
// render the prose value first, then turn markers into localized chips.
// Plain text without markers is returned unchanged (as a string).
import type { ReactNode } from "react";
import { renderMarkers, renderMarkersPlain, type MarkerTranslator } from "../markers.ts";
import {
  renderProseList,
  renderProseValue,
  renderSummaryValue,
  type ProseTranslator,
  type ProseValue,
} from "./prose.ts";

/** Render a ProseValue (code ref or stored string) with marker chips. */
export function renderProseMarkers(
  value: ProseValue | null | undefined,
  prose: ProseTranslator,
  markerT: MarkerTranslator,
): ReactNode {
  return renderMarkers(renderProseValue(value, prose), markerT);
}

/** Plain-text variant for attributes (`title`, `aria-label`) and React keys —
 * markers become their localized catalog label, never a React element. */
export function renderProsePlain(
  value: ProseValue | null | undefined,
  prose: ProseTranslator,
  markerT: MarkerTranslator,
): string {
  return renderMarkersPlain(renderProseValue(value, prose), markerT);
}

/** Render a ProseValue list with marker chips. */
export function renderProseListMarkers(
  values: ReadonlyArray<ProseValue> | null | undefined,
  prose: ProseTranslator,
  markerT: MarkerTranslator,
  separator = "",
): ReactNode {
  return renderMarkers(renderProseList(values, prose, separator), markerT);
}

/** Render a step-summary record (narrative + deterministic code clauses) with
 * marker chips. */
export function renderSummaryMarkers(
  record: { summary?: string; summaryCodes?: ReadonlyArray<ProseValue> } | null | undefined,
  prose: ProseTranslator,
  markerT: MarkerTranslator,
): ReactNode {
  return renderMarkers(renderSummaryValue(record, prose), markerT);
}

/** Render a raw generated narrative string with marker chips. */
export function renderTextMarkers(text: string | null | undefined, markerT: MarkerTranslator): ReactNode {
  return renderMarkers(text ?? "", markerT);
}
