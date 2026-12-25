// UI-only mapping from the strings capmComponentGaps() emits (db/lib/wacc-components.ts) to
// next-intl keys under stages.s8.wacc.waccPanel. The registry keys stay the API contract;
// this file only decides how a gap is worded on screen.

const GAP_KEYS: Readonly<Record<string, string>> = {
  "wacc.risk_free": "gap.riskFree",
  "wacc.erp": "gap.erp",
  "wacc.tax_rate": "gap.taxRate",
  "wacc.target_de": "gap.targetDe",
  "wacc.beta_unlevered | wacc.beta_levered": "gap.beta",
  "wacc.cost_of_debt | wacc.debt_spread": "gap.costOfDebt",
};

/** The observed D/E gap carries Korean prose after the key, so it matches by prefix. */
const OBSERVED_DE_PREFIX = "wacc.observed_de";

/** Every i18n key this helper can return (for catalog parity checks). */
export const CAPM_GAP_LABEL_KEYS: readonly string[] = [...Object.values(GAP_KEYS), "gap.observedDe"];

/** Returns the waccPanel-relative i18n key for a gap string, or null when the gap is unknown. */
export function capmGapLabelKey(gap: string): string | null {
  const exact = GAP_KEYS[gap];
  if (exact) return exact;
  if (gap === OBSERVED_DE_PREFIX || gap.startsWith(`${OBSERVED_DE_PREFIX} `)) return "gap.observedDe";
  return null;
}
