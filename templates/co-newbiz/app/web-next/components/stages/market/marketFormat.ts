import { type TranslatorFn, resolveLabels } from "../../../i18n/config.ts";
import { formatFixed, formatNumber, type Locale } from "../../../lib/format.ts";
import { CHAIN_RELATION } from "../../../lib/sizing-propagation.ts";
// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
//
// Percentages on this surface never use an inline toFixed: they go through
// lib/format.ts (formatPct / pctPoints), which owns the project display precision
// (PCT_DECIMALS — user decision 2026-12-14, two decimals for every percentage).

export const SEGMENT_COLORS = [0, 1, 2, 3, 4];
export const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const POSITION_LABELS = (tr: TranslatorFn): Record<string, string> =>
  resolveLabels(tr, {
    upstream: "stages.s1.marketFormat.upstreamMaterialsAndParts",
    midstream: "stages.s1.marketFormat.midstreamAssemblyAndProcessing",
    downstream: "stages.s1.marketFormat.downstreamFinishedGoodsDemandSide",
  });

/** Stored chain relation codes (Korean enum values stay stored — design §8) → catalog keys. */
const CHAIN_RELATION_LABEL_KEYS: Record<string, string> = {
  [CHAIN_RELATION.forward]: "common.downstreamDemand",
  [CHAIN_RELATION.forward2]: "common.secondTierDownstream",
  [CHAIN_RELATION.backward]: "common.upstreamSupply",
  [CHAIN_RELATION.backward2]: "common.secondTierUpstream",
  downstream: "common.downstreamDemand",
  second_tier_downstream: "common.secondTierDownstream",
  upstream: "common.upstreamSupply",
  second_tier_upstream: "common.secondTierUpstream",
};

export function chainRelationLabel(relation: string | null | undefined, tr: TranslatorFn): string {
  if (!relation) return "";
  const key = CHAIN_RELATION_LABEL_KEYS[relation];
  return key ? tr(key) : relation;
}

/** Anchor totals below $10B keep two decimals — Math.round turned $0.9B into "$1B" (user-manual D-13). */
export function fmtBillions(n: number, locale: Locale | string = "ko"): string {
  return Math.abs(n) >= 10
    ? formatNumber(Math.round(n), locale, { maximumFractionDigits: 0 })
    : formatFixed(n, 2, locale, { useGrouping: false });
}
