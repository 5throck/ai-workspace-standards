// Cell-level correction draft — the shared shapes for the per-cell CAGR/band editor
// (design 2026-12-12-s1-consistency §5.7 slice 2, §4.7).
//
// Why this file exists: the editor is a `.tsx` component and the hook that owns the
// draft is a `.ts` module. A `.ts` module importing a `.tsx` value drags JSX into every
// project that type-checks it (TS6142 under the root tsconfig, which has no `--jsx`), so
// the draft shapes live here — plain TypeScript, no React, client-safe — and both sides
// import them. Same pattern as the API contract types living in `market-sizing.ts`.
//
// Units: the screen speaks percent (CAGR, band bounds). The request body speaks fractions
// (0–0.25) for those two and percent for weight/mix. The conversion happens once, in
// `buildCorrectionChanges`, and folds to 1e-6 so 8.1% stores 0.081 — never
// 0.08100000000000002.

import { formatPct } from "./format.ts";

export interface CellDraftValues {
  /** `${region}|${segment}` → screen input string (percent). */
  cagr: Record<string, string>;
  bandDown: Record<string, string>;
  bandUp: Record<string, string>;
  /**
   * `${region}|${segment}` → true when a person staged the removal of that cell's
   * band override (design §10.8, DEC-20261214-02). A stored override is withdrawn
   * as its **own** change kind — sending the default bounds reads as "no change",
   * so it could never undo anything. Optional so older drafts stay valid.
   */
  bandRemove?: Record<string, boolean>;
}

export const cellKey = (region: string, segment: string): string => `${region}|${segment}`;

/** A stored growth fraction as a screen percent string — `""` means "unchanged". */
export const pctOf = (fraction: number): string => formatPct(fraction, { suffix: "" });
