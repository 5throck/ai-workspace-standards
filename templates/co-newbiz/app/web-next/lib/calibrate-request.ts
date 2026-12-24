// Request validation for the proxy-chain calibrate route.

export interface CalibrateItem {
  from_industry_id: string;
  to_industry_id: string;
  from_series_id: string;
  to_series_id: string;
  period_from: string; // YYYY-MM
  period_to: string; // YYYY-MM
  evidence_ref?: string;
}

/** Industry and series ids: letters/digits plus `_ . : / -`, starting with a letter or digit. */
const ID_RE = /^[\p{L}\p{N}][\p{L}\p{N}_.:/-]{0,199}$/u;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Free-text reference: one line, not option-shaped. */
const EVIDENCE_REF_RE = /^(?!-)\P{Cc}{1,500}$/u;

const matches = (value: unknown, re: RegExp): value is string => typeof value === "string" && re.test(value);

/** The validated items, or null when any item is malformed. */
export function parseCalibrateItems(raw: unknown): CalibrateItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: CalibrateItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const { from_industry_id, to_industry_id, from_series_id, to_series_id, period_from, period_to, evidence_ref } =
      entry as Record<string, unknown>;
    if (
      !matches(from_industry_id, ID_RE) ||
      !matches(to_industry_id, ID_RE) ||
      !matches(from_series_id, ID_RE) ||
      !matches(to_series_id, ID_RE) ||
      !matches(period_from, PERIOD_RE) ||
      !matches(period_to, PERIOD_RE)
    )
      return null;
    const hasRef = evidence_ref !== undefined && evidence_ref !== null && evidence_ref !== "";
    if (hasRef && !matches(evidence_ref, EVIDENCE_REF_RE)) return null;
    items.push({
      from_industry_id,
      to_industry_id,
      from_series_id,
      to_series_id,
      period_from,
      period_to,
      ...(hasRef ? { evidence_ref: evidence_ref as string } : {}),
    });
  }
  return items;
}
