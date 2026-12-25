// Pure form helpers/state shape for DataSourceRequiredNotice's external reference
// form (design 2026-12-15-s1-search-source-acquisition D-9/D-12). Re-exported from
// DataSourceRequiredNotice for consumers/tests; no React dependencies.
export type RefGeography = "" | "domestic" | "global";

export interface RefForm {
  source_label: string;
  source_url: string;
  target_year: string;
  external_cagr_pct: string;
  external_size_b: string;
  market_geography: RefGeography;
  base_year: string;
  base_size_b: string;
}

export interface ExternalReferenceViewLike {
  source_label: string;
  source_url?: string | null;
  target_year?: number | null;
  external_cagr_pct?: number | null;
  external_size_b?: number | null;
  market_geography?: "domestic" | "global" | "unspecified" | null;
  base_year?: number | null;
  base_size_b?: number | null;
}

const REF_FORM_FIELDS: Array<Exclude<keyof RefForm, "market_geography">> = [
  "source_label",
  "source_url",
  "target_year",
  "external_cagr_pct",
  "external_size_b",
  "base_year",
  "base_size_b",
];

export function normalizeRefGeography(geography?: "domestic" | "global" | "unspecified" | null): RefGeography {
  return geography === "domestic" || geography === "global" ? geography : "";
}

export function valueToText(v: string | number | undefined | null): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v);
  return s.length > 0 ? s : null;
}

export function makeEmptyRefForm(geography?: "domestic" | "global" | null): RefForm {
  return {
    source_label: "",
    source_url: "",
    target_year: "2030",
    external_cagr_pct: "",
    external_size_b: "",
    market_geography: normalizeRefGeography(geography),
    base_year: "",
    base_size_b: "",
  };
}

export function refFormSnapshot(form: RefForm): string {
  return JSON.stringify(REF_FORM_FIELDS.map((key) => String(form[key] ?? "").trim()));
}

export function formFromReference(ref: ExternalReferenceViewLike): RefForm {
  return {
    source_label: valueToText(ref.source_label) ?? "",
    source_url: valueToText(ref.source_url) ?? "",
    target_year: valueToText(ref.target_year) ?? "",
    external_cagr_pct: valueToText(ref.external_cagr_pct) ?? "",
    external_size_b: valueToText(ref.external_size_b) ?? "",
    market_geography: normalizeRefGeography(ref.market_geography),
    base_year: valueToText(ref.base_year) ?? "",
    base_size_b: valueToText(ref.base_size_b) ?? "",
  };
}

/**
 * Populate empty fields from a saved/active external reference without overwriting
 * user-entered values. The untouched default target_year ("2030") may be replaced
 * by the saved reference's target year.
 */
export function applyReferenceToEmptyFields(
  current: RefForm,
  ref: ExternalReferenceViewLike,
  opts: { targetYearTouched?: boolean } = {},
): { form: RefForm; changed: boolean } {
  const incoming = formFromReference(ref);
  const next: RefForm = { ...current };
  let changed = false;
  for (const key of REF_FORM_FIELDS) {
    const value = incoming[key];
    if (!value) continue;
    const untouchedDefaultTargetYear =
      key === "target_year" && !opts.targetYearTouched && next.target_year.trim() === "2030";
    // never overwrite a user-entered value
    if (next[key].trim() !== "" && !untouchedDefaultTargetYear) continue;
    if (next[key] === value) continue;
    next[key] = value;
    changed = true;
  }
  if (incoming.market_geography !== "" && next.market_geography === "") {
    next.market_geography = incoming.market_geography;
    changed = true;
  }
  return { form: next, changed };
}
