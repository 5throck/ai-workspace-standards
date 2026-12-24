// Frontend-safe helpers for the legacy incomplete external-reference retirement UI
// (design 2026-12-15-s1-reference-horizon-legacy-retirement §4, D-7/D-9).
// Pure parsing/state helpers plus the two small API lookups the rerun flow needs.
import { api } from "../../../lib/api.ts";
import { LEGACY_REFERENCE_FAILURE_CODE, type LegacyReferenceField } from "../../../lib/market-pinning.ts";

export type { LegacyReferenceField };
export { LEGACY_REFERENCE_FAILURE_CODE };

export type LegacyReferenceMissingKey =
  | "legacyReferenceMissingFieldBaseYear"
  | "legacyReferenceMissingFieldBaseSize"
  | "legacyReferenceMissingFieldGeography";

const FIELD_KEYS: Record<LegacyReferenceField, LegacyReferenceMissingKey> = {
  base_year: "legacyReferenceMissingFieldBaseYear",
  base_size_b: "legacyReferenceMissingFieldBaseSize",
  market_geography: "legacyReferenceMissingFieldGeography",
};

const LEGACY_FIELDS: readonly LegacyReferenceField[] = ["base_year", "base_size_b", "market_geography"];

export function isLegacyReferenceField(value: unknown): value is LegacyReferenceField {
  return typeof value === "string" && (LEGACY_FIELDS as readonly string[]).includes(value);
}

export function missingFieldsFromUnknown(value: unknown): LegacyReferenceField[] {
  if (!Array.isArray(value)) return [];
  const out: LegacyReferenceField[] = [];
  for (const item of value) {
    if (isLegacyReferenceField(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

export function isLegacyReferenceFailureMessage(message: string | null | undefined): boolean {
  return typeof message === "string" && message.includes(LEGACY_REFERENCE_FAILURE_CODE);
}

/**
 * Parse the stored D-4 error message for the inline row alert context:
 * the reference label and missing fields in parentheses after the failure code.
 * No locale-specific words are matched; only the ASCII code/field tokens.
 */
export function parseLegacyReferenceFailureMessage(message: string | null | undefined): {
  label: string | null;
  missingFields: LegacyReferenceField[];
} {
  if (!isLegacyReferenceFailureMessage(message)) return { label: null, missingFields: [] };
  const groups = [...(message as string).matchAll(/\(([^)]*)\)/g)].map((m) => (m[1] ?? "").trim());
  const codeIndex = groups.findIndex((g) => g === LEGACY_REFERENCE_FAILURE_CODE);
  if (codeIndex < 0 || groups.length < codeIndex + 3) return { label: null, missingFields: [] };
  const label = groups[codeIndex + 1] || null;
  const missingFields: LegacyReferenceField[] = [];
  for (const match of groups[codeIndex + 2].matchAll(/\b(base_year|base_size_b|market_geography)\b/g)) {
    const field = match[1];
    if (isLegacyReferenceField(field) && !missingFields.includes(field)) missingFields.push(field);
  }
  return { label, missingFields };
}

export function joinLegacyMissingFields(
  fields: readonly LegacyReferenceField[],
  translate: (key: LegacyReferenceMissingKey) => string,
): string {
  return fields.map((field) => translate(FIELD_KEYS[field])).join(", ");
}

export interface LegacyReferenceClientView {
  id: string;
  source_label: string;
  legacy_incomplete?: boolean;
  missing_fields?: LegacyReferenceField[];
}

export interface LegacyRerunTarget {
  primaryName: string;
  analysisId: string;
  industryId: string | null;
  propagationItemId?: string | null;
}

export interface LegacyReferenceAlertDetails {
  referenceId: string | null;
  referenceLabel: string;
  missingFields: LegacyReferenceField[];
}

export interface LegacyRefActionState {
  phase: "idle" | "alert" | "superseding" | "error";
  open: boolean;
  referenceId: string | null;
  referenceLabel: string;
  missingFields: LegacyReferenceField[];
  target: LegacyRerunTarget | null;
  busy: boolean;
  error: string | null;
}

export const emptyLegacyRefAction = (): LegacyRefActionState => ({
  phase: "idle",
  open: false,
  referenceId: null,
  referenceLabel: "",
  missingFields: [],
  target: null,
  busy: false,
  error: null,
});

export function legacyAlertState(
  details: LegacyReferenceAlertDetails,
  target: LegacyRerunTarget,
): LegacyRefActionState {
  return {
    phase: "alert",
    open: true,
    referenceId: details.referenceId,
    referenceLabel: details.referenceLabel,
    missingFields: details.missingFields,
    target,
    busy: false,
    error: null,
  };
}

/** Extract the 409 `reference_legacy_incomplete` details from an API error, or null. */
export function legacyReferenceDetailsFromError(err: unknown): LegacyReferenceAlertDetails | null {
  if (!err || typeof err !== "object") return null;
  const candidate = err as { code?: unknown; details?: unknown };
  if (candidate.code !== LEGACY_REFERENCE_FAILURE_CODE) return null;
  const details =
    candidate.details && typeof candidate.details === "object" ? (candidate.details as Record<string, unknown>) : {};
  return {
    referenceId: typeof details.reference_id === "string" ? details.reference_id : null,
    referenceLabel: typeof details.reference_label === "string" ? details.reference_label : "",
    missingFields: missingFieldsFromUnknown(details.missing_fields),
  };
}

/** GET the active (non-superseded) external reference for an industry. */
export async function fetchActiveExternalReference(industryId: string): Promise<LegacyReferenceClientView | null> {
  const res = await api.get<{ reference: LegacyReferenceClientView | null }>(
    `/api/market-overview/industry/${encodeURIComponent(industryId)}/external-reference`,
  );
  return res.data.reference ?? null;
}

/** Resolve industry_id for an analysis from the existing analyses list lookup. */
export async function resolveIndustryIdForAnalysis(analysisId: string): Promise<string | null> {
  const res = await api.get<{ analyses: Array<{ id: string; industry_id?: string | null }> }>(
    "/api/market-overview/analyses",
  );
  return res.data.analyses.find((row) => row.id === analysisId)?.industry_id ?? null;
}
