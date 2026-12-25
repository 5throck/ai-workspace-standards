// sizing-cagr-display.ts — one reading of a stored `consistency.bottomUpCagr`
// (design 2026-12-13-cagr-leg-segmentation §3.4.2). The stored number can be a
// whole-path rate ("single") or one leg of a reversed path ("last_leg"); a
// `last_leg` number may never be printed without its legs and years, and a
// non-finite number is reported as not measured rather than as "NaN%".
//
// Pure: no I/O, no locale. Callers own the words; this module owns the numbers
// and the leg range text ("2026→2028 -7.80% · 2028→2030 +29.60%"). Percentage
// precision comes from the project standard (lib/format.ts PCT_DECIMALS).

import { formatPct } from "./format.ts";
import type { SizingCagrLeg } from "./market-sizing.ts";

export interface StoredCagrSource {
  bottomUpCagr?: number | null;
  bottomUpCagrBasis?: "single" | "last_leg";
  bottomUpCagrBreakPeriod?: string;
  bottomUpCagrLegs?: SizingCagrLeg[];
}

export interface StoredCagrView {
  /** The stored rate, or null when it is not a finite number (never NaN). */
  value: number | null;
  basis: "single" | "last_leg";
  /** The break year of the composite path, when the basis is `last_leg`. */
  breakPeriod: string | null;
  legs: SizingCagrLeg[];
  /** True when the number is a single leg of a reversed path and must be shown with its legs. */
  legOnly: boolean;
}

export function storedCagrView(source: StoredCagrSource | null | undefined): StoredCagrView {
  const raw = source?.bottomUpCagr;
  const legs = Array.isArray(source?.bottomUpCagrLegs) ? source.bottomUpCagrLegs : [];
  const basis = source?.bottomUpCagrBasis === "last_leg" || legs.length > 1 ? "last_leg" : "single";
  return {
    value: raw != null && Number.isFinite(raw) ? raw : null,
    basis,
    breakPeriod: source?.bottomUpCagrBreakPeriod ?? legs[0]?.toPeriod ?? null,
    legs,
    legOnly: basis === "last_leg",
  };
}

const signed = (pct: number): string => formatPct(pct, { unit: "percent", signed: true });

/** "2026→2028 -7.8% · 2028→2030 +29.6%" — years always, order preserved. */
export function cagrLegsText(legs: ReadonlyArray<SizingCagrLeg>): string {
  return legs
    .map(
      (leg) =>
        `${leg.fromPeriod}→${leg.toPeriod} ${leg.cagrPct == null || !Number.isFinite(leg.cagrPct) ? "—" : signed(leg.cagrPct)}`,
    )
    .join(" · ");
}

/** The rate as text: "14.39%", or null when the value is not measured. */
export function cagrPctText(view: StoredCagrView): string | null {
  return view.value == null ? null : formatPct(view.value, { unit: "percent" });
}

/**
 * The rate as one prompt-safe token. A reversed path appends its basis and legs,
 * so a model reading the prompt cannot take the last leg for the whole-period
 * growth; a non-finite number reads "n/a" instead of "NaN%".
 */
export function cagrPromptValue(source: StoredCagrSource | null | undefined): string {
  const view = storedCagrView(source);
  if (view.value == null) return "n/a";
  if (!view.legOnly) return formatPct(view.value, { unit: "percent" });
  return `${formatPct(view.value, { unit: "percent" })} [last leg only; break ${view.breakPeriod ?? "?"}; legs ${cagrLegsText(view.legs)}]`;
}

/**
 * True when a surface may print `view` as a plain headline rate. A reversed
 * path never may: it has to print `cagrLegsText(view.legs)` with it.
 */
export function printsAsHeadline(view: StoredCagrView): boolean {
  return !view.legOnly && view.value != null;
}
