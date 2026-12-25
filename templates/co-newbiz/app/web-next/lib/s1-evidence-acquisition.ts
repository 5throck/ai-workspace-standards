// @version 1.0.0
/**
 * S1 default evidence acquisition — pure contracts and helpers (design
 * 2026-12-17-s1-default-evidence-acquisition-design, ADR-0235).
 *
 * No DB, no I/O, no LLM imports. Server-derived evidence tiers, coverage /
 * conflict summaries, external-forecast comparability, supporting-source
 * candidates, failure classification and the deterministic sourced-model draft
 * builder live here so the pipeline, routes, UI and offline tests share one
 * implementation.
 */
import { createHash } from "node:crypto";

import { z } from "zod";

import { buildSourcedRegionalMatrix, sourcedRegionalModelSchema } from "./market-sourced-regional-model.ts";
import type { SizingMatrix } from "./market-sizing.ts";
import type { PublisherPageEvidence, PublisherSeriesEvidence, PublisherSeriesLevel } from "./s1-publisher-series.ts";

export const S1_DEFAULT_EVIDENCE_FLAG = "S1_DEFAULT_EVIDENCE_ACQUISITION";

/**
 * Rollout switch. The rollback/canary override is explicit: setting
 * S1_DEFAULT_EVIDENCE_ACQUISITION=false|0|off disables the orchestrator while
 * keeping stored metadata readable. Unset means the implemented default.
 */
export function isDefaultEvidenceAcquisitionEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env[S1_DEFAULT_EVIDENCE_FLAG] ?? "").trim().toLowerCase();
  return !(raw === "false" || raw === "0" || raw === "off" || raw === "no");
}

export const EVIDENCE_MODES = ["standard", "lightweight", "manual_seed", "legacy"] as const;
export type EvidenceAcquisitionMode = (typeof EVIDENCE_MODES)[number];

export const EVIDENCE_TIERS = ["standard", "limited", "manual_curated", "legacy_unknown"] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];

export const EVIDENCE_STATUSES = ["approved", "pending_review", "limited", "manual_curated", "legacy_unknown"] as const;
export type EvidenceAcquisitionStatus = (typeof EVIDENCE_STATUSES)[number];

export const EVIDENCE_REVIEW_STATES = ["pending", "approved", "rejected", "published", "cancelled"] as const;
export type EvidenceReviewState = (typeof EVIDENCE_REVIEW_STATES)[number];

export const EVIDENCE_REASON_CODES = [
  "lightweight_requested",
  "no_publisher_series",
  "publisher_series_geography_mismatch",
  "publisher_pages_restricted",
  "publisher_evidence_unavailable",
  "publisher_pages_limited",
  "budget_exhausted",
  "no_publisher_observations",
  "no_sourced_model_input",
  "sourced_model_missing",
  "supporting_sources_none",
  "comparability_missing",
  "evidence_review_required",
  "provider_quota_exhausted",
  "provider_rate_limited",
  "provider_config_error",
  "publisher_restricted",
  "extraction_parse_failure",
  "schema_conflict_rejected",
  "unsupported_geography_scope",
  "human_rejected",
  "legacy_version_without_evidence_metadata",
  "initial_base_requires_seed",
] as const;
export type EvidenceReasonCode = (typeof EVIDENCE_REASON_CODES)[number];

export const MISSING_ACTION_CODES = [
  "acquire_publisher_series",
  "refresh_publisher_evidence",
  "resolve_evidence_conflicts",
  "build_sourced_model",
  "accept_or_review_supporting_source",
  "record_comparability_review",
  "complete_human_evidence_review",
  "restore_provider_quota",
] as const;
export type MissingActionCode = (typeof MISSING_ACTION_CODES)[number];

export interface EvidenceCoverageSummary {
  adapter_id: string | null;
  publisher: string | null;
  edition: string | null;
  geography_scope: "global" | "domestic" | null;
  page_count: number;
  by_status: Record<string, number>;
  conflict_count: number;
  limits_hit: string[];
  requested_scopes: Array<{ level: string; geography: string; status: string }>;
  missing_actions: MissingActionCode[];
}

export interface ForecastComparabilityCheck {
  key: "geography" | "scope" | "unit" | "period";
  comparable: boolean | null;
  internal: string | null;
  external: string | null;
  reason?: string;
}

export interface ForecastComparabilityRecord {
  status: "comparable" | "partially_comparable" | "not_comparable" | "unavailable";
  numeric_comparison_allowed: boolean;
  checks: ForecastComparabilityCheck[];
  internal: {
    geography: string | null;
    size_usd_b: number | null;
    cagr_pct: number | null;
    base_year: number | null;
    target_year: number | null;
    unit: string;
    market_scope: string | null;
  };
  external: {
    source_label: string | null;
    source_url: string | null;
    geography: string | null;
    size_usd_b: number | null;
    cagr_pct: number | null;
    base_year: number | null;
    target_year: number | null;
    unit: string;
    market_scope: string | null;
  } | null;
  gaps: {
    size_gap_pct?: number;
    cagr_gap_pct_points?: number;
    cagr_relative_gap_pct?: number;
  };
  conflicts: Array<{
    kind: "size" | "cagr";
    severity: "review";
    value: number;
    detail_key: "external_forecast_size_gap" | "external_forecast_cagr_gap";
  }>;
  reasons: string[];
}

export interface EvidenceAcquisitionReviewInfo {
  decision: "approved" | "rejected" | null;
  decided_by: string | null;
  decided_at: string | null;
  reason: string | null;
  base_version_no: number | null;
}

export interface EvidenceAcquisitionBudgetState {
  page_budget?: number;
  pages_fetched?: number;
  limits_hit: string[];
  adapter_id?: string | null;
}

export interface EvidenceAcquisitionMetadata {
  mode: EvidenceAcquisitionMode;
  tier: EvidenceTier;
  status: EvidenceAcquisitionStatus;
  publisher_evidence_run_id: string | null;
  evidence_digest: string | null;
  model_digest: string | null;
  supporting_source_ids: string[];
  coverage_summary: EvidenceCoverageSummary | null;
  comparability: ForecastComparabilityRecord | null;
  limits: string[];
  budget_state: EvidenceAcquisitionBudgetState | null;
  review: EvidenceAcquisitionReviewInfo | null;
  reasons: string[];
}

export interface SupportingSourceMetric {
  label: string;
  value: number;
  unit: string;
  basis: "reported" | "calculated";
  calculation?: string;
}

export interface SupportingSourceCandidateInput {
  source_label: string;
  source_url: string;
  reference_year: number;
  geography: string;
  market_scope: string;
  metrics: SupportingSourceMetric[];
  limitations?: string;
}

export interface SupportingSourceCandidate {
  candidate_key: string;
  origin: "publisher_evidence" | "external_reference";
  candidate: SupportingSourceCandidateInput;
  rationale: string;
}

export interface DerivedSourcedModelResult {
  ok: boolean;
  model?: z.infer<typeof sourcedRegionalModelSchema>;
  reason?: string;
  detail?: string;
}

const shortText = z.string().trim().min(1).max(300);
const noteText = z.string().trim().min(1).max(2000);
const amountNumber = z.number().finite().min(0).max(1e9);
const yearNumber = z.number().int().min(1900).max(2200);

export const evidenceCoverageSummarySchema = z.object({
  adapter_id: z.string().nullable(),
  publisher: z.string().nullable(),
  edition: z.string().nullable(),
  geography_scope: z.enum(["global", "domestic"]).nullable(),
  page_count: z.number().int().min(0),
  by_status: z.record(z.string(), z.number().int().min(0)),
  conflict_count: z.number().int().min(0),
  limits_hit: z.array(z.string()),
  requested_scopes: z.array(z.object({ level: z.string(), geography: z.string(), status: z.string() })),
  missing_actions: z.array(z.enum(MISSING_ACTION_CODES)),
});

export const forecastComparabilityRecordSchema = z.object({
  status: z.enum(["comparable", "partially_comparable", "not_comparable", "unavailable"]),
  numeric_comparison_allowed: z.boolean(),
  checks: z.array(
    z.object({
      key: z.enum(["geography", "scope", "unit", "period"]),
      comparable: z.boolean().nullable(),
      internal: z.string().nullable(),
      external: z.string().nullable(),
      reason: z.string().optional(),
    }),
  ),
  internal: z.object({
    geography: z.string().nullable(),
    size_usd_b: z.number().nullable(),
    cagr_pct: z.number().nullable(),
    base_year: z.number().int().nullable(),
    target_year: z.number().int().nullable(),
    unit: z.string(),
    market_scope: z.string().nullable(),
  }),
  external: z
    .object({
      source_label: z.string().nullable(),
      source_url: z.string().nullable(),
      geography: z.string().nullable(),
      size_usd_b: z.number().nullable(),
      cagr_pct: z.number().nullable(),
      base_year: z.number().int().nullable(),
      target_year: z.number().int().nullable(),
      unit: z.string(),
      market_scope: z.string().nullable(),
    })
    .nullable(),
  gaps: z.object({
    size_gap_pct: z.number().optional(),
    cagr_gap_pct_points: z.number().optional(),
    cagr_relative_gap_pct: z.number().optional(),
  }),
  conflicts: z.array(
    z.object({
      kind: z.enum(["size", "cagr"]),
      severity: z.literal("review"),
      value: z.number(),
      detail_key: z.enum(["external_forecast_size_gap", "external_forecast_cagr_gap"]),
    }),
  ),
  reasons: z.array(z.string()),
});

export const evidenceAcquisitionMetadataSchema = z.object({
  mode: z.enum(EVIDENCE_MODES),
  tier: z.enum(EVIDENCE_TIERS),
  status: z.enum(EVIDENCE_STATUSES),
  publisher_evidence_run_id: z.string().nullable(),
  evidence_digest: z.string().nullable(),
  model_digest: z.string().nullable(),
  supporting_source_ids: z.array(z.string()),
  coverage_summary: evidenceCoverageSummarySchema.nullable(),
  comparability: forecastComparabilityRecordSchema.nullable(),
  limits: z.array(z.string()),
  budget_state: z
    .object({
      page_budget: z.number().int().min(0).optional(),
      pages_fetched: z.number().int().min(0).optional(),
      limits_hit: z.array(z.string()),
      adapter_id: z.string().nullable().optional(),
    })
    .nullable(),
  review: z
    .object({
      decision: z.enum(["approved", "rejected"]).nullable(),
      decided_by: z.string().nullable(),
      decided_at: z.string().nullable(),
      reason: z.string().nullable(),
      base_version_no: z.number().int().nullable(),
    })
    .nullable(),
  reasons: z.array(z.string()),
});

export const supportingSourceCandidateSchema = z.object({
  candidate_key: z.string().trim().min(1).max(120),
  origin: z.enum(["publisher_evidence", "external_reference"]),
  candidate: z.object({
    source_label: shortText,
    source_url: z
      .string()
      .trim()
      .max(2048)
      .url()
      .regex(/^https?:\/\//i),
    reference_year: yearNumber,
    geography: shortText,
    market_scope: noteText,
    metrics: z
      .array(
        z.object({
          label: shortText,
          value: amountNumber,
          unit: shortText,
          basis: z.enum(["reported", "calculated"]),
          calculation: noteText.optional(),
        }),
      )
      .min(1)
      .max(20),
    limitations: z.string().trim().min(1).max(4000).optional(),
  }),
  rationale: noteText,
});

export function legacyEvidenceMetadata(
  reason = "legacy_version_without_evidence_metadata",
): EvidenceAcquisitionMetadata {
  return {
    mode: "legacy",
    tier: "legacy_unknown",
    status: "legacy_unknown",
    publisher_evidence_run_id: null,
    evidence_digest: null,
    model_digest: null,
    supporting_source_ids: [],
    coverage_summary: null,
    comparability: null,
    limits: [],
    budget_state: null,
    review: null,
    reasons: [reason],
  };
}

/**
 * Read the server-stored evidence metadata from a version payload. Older
 * versions without metadata read as `legacy_unknown` without any payload
 * rewrite.
 */
export function readEvidenceAcquisitionFromPayload(payload: unknown): EvidenceAcquisitionMetadata {
  let root: unknown = payload;
  if (typeof payload === "string") {
    try {
      root = JSON.parse(payload) as unknown;
    } catch {
      return legacyEvidenceMetadata();
    }
  }
  if (typeof root !== "object" || root === null || Array.isArray(root)) return legacyEvidenceMetadata();
  const rec = root as Record<string, unknown>;
  const matrix = rec.matrix && typeof rec.matrix === "object" ? (rec.matrix as Record<string, unknown>) : null;
  const raw = matrix?.evidenceAcquisition ?? rec.evidenceAcquisition;
  if (!raw || typeof raw !== "object") return legacyEvidenceMetadata();
  const parsed = evidenceAcquisitionMetadataSchema.safeParse(raw);
  return parsed.success ? parsed.data : legacyEvidenceMetadata();
}

export function coverageSummaryFromEvidence(evidence: PublisherSeriesEvidence): EvidenceCoverageSummary {
  const byStatus: Record<string, number> = {};
  for (const page of evidence.pages ?? []) {
    byStatus[page.status] = (byStatus[page.status] ?? 0) + 1;
  }
  const conflictCount = (evidence.pages ?? []).reduce(
    (count, page) => count + (page.possible_conflicts?.length ?? 0),
    0,
  );
  const limitsHit = [...(evidence.limits_hit ?? [])];
  const missing: MissingActionCode[] = [];
  if (limitsHit.length > 0) missing.push("refresh_publisher_evidence");
  if (conflictCount > 0) missing.push("resolve_evidence_conflicts");
  const evidenceFound = byStatus.evidence_found ?? 0;
  const inaccessible = (evidence.pages ?? []).some(
    (page) =>
      page.status === "unavailable" &&
      typeof page.reason === "string" &&
      /robot|restricted|forbidden/i.test(page.reason),
  );
  if (inaccessible) missing.push("refresh_publisher_evidence");
  if (evidenceFound === 0) {
    const hasScopeOutcome = (evidence.pages ?? []).some((page) =>
      ["no_public_evidence", "listed_only", "unavailable", "edition_unconfirmed"].includes(page.status),
    );
    if (!hasScopeOutcome) missing.push("acquire_publisher_series");
  }
  const adapterId = evidence.adapter_id ?? null;
  return {
    adapter_id: adapterId,
    publisher: evidence.publisher ?? null,
    edition: evidence.edition ?? null,
    geography_scope: evidence.geography_scope ?? null,
    page_count: evidence.pages?.length ?? 0,
    by_status: byStatus,
    conflict_count: conflictCount,
    limits_hit: limitsHit,
    requested_scopes: (evidence.pages ?? []).map((page) => ({
      level: page.level,
      geography: page.geography,
      status: page.status,
    })),
    missing_actions: [...new Set(missing)],
  };
}

export function reasonsFromCoverage(evidence: PublisherSeriesEvidence | null): EvidenceReasonCode[] {
  const reasons: EvidenceReasonCode[] = [];
  if (!evidence) return ["no_publisher_series"];
  const pages = evidence.pages ?? [];
  const evidenceFound = pages.some((page) => page.status === "evidence_found");
  if (!evidenceFound) reasons.push("no_publisher_observations");
  if ((evidence.limits_hit ?? []).length > 0) reasons.push("budget_exhausted");
  if (
    pages.some(
      (page) =>
        page.status === "unavailable" &&
        typeof page.reason === "string" &&
        /robot|restricted|forbidden/i.test(page.reason),
    )
  ) {
    reasons.push("publisher_pages_restricted");
  } else if (pages.some((page) => page.status === "unavailable")) {
    reasons.push("publisher_evidence_unavailable");
  }
  if (
    pages.some((page) =>
      ["listed_only", "no_public_evidence", "edition_unconfirmed", "not_fetched"].includes(page.status),
    )
  ) {
    reasons.push("publisher_pages_limited");
  }
  if (pages.some((page) => (page.possible_conflicts?.length ?? 0) > 0)) {
    reasons.push("evidence_review_required");
  }
  return [...new Set(reasons)];
}

export function deriveEvidenceTier(input: {
  mode: EvidenceAcquisitionMode;
  hasPrimary?: boolean;
  hasPublisherRun?: boolean;
  publisherEvidenceFound?: boolean;
  hasSourcedModel?: boolean;
  supportingSourceCount?: number;
  supportingCandidatesReviewed?: boolean;
  comparabilityRecorded?: boolean;
  budgetExhausted?: boolean;
  pageRestricted?: boolean;
}): { tier: EvidenceTier; reasons: EvidenceReasonCode[] } {
  if (input.mode === "manual_seed") return { tier: "manual_curated", reasons: [] };
  if (input.mode === "legacy") return { tier: "legacy_unknown", reasons: ["legacy_version_without_evidence_metadata"] };
  const reasons: EvidenceReasonCode[] = [];
  if (input.mode === "lightweight") reasons.push("lightweight_requested");
  if (input.hasPrimary === false) reasons.push("no_publisher_observations");
  if (!input.hasPublisherRun) reasons.push("no_publisher_series");
  else if (!input.publisherEvidenceFound) reasons.push("no_publisher_observations");
  if (input.budgetExhausted) reasons.push("budget_exhausted");
  if (input.pageRestricted) reasons.push("publisher_pages_restricted");
  if (input.hasPublisherRun && input.publisherEvidenceFound && !input.hasSourcedModel) {
    reasons.push("no_sourced_model_input");
  }
  if ((input.supportingSourceCount ?? 0) < 1 && !input.supportingCandidatesReviewed) {
    reasons.push("supporting_sources_none");
  }
  if (!input.comparabilityRecorded) reasons.push("comparability_missing");
  const unique = [...new Set(reasons)];
  return { tier: unique.length === 0 ? "standard" : "limited", reasons: unique };
}

export function buildEvidenceAcquisitionMetadata(input: {
  mode: EvidenceAcquisitionMode;
  tier: EvidenceTier;
  status: EvidenceAcquisitionStatus;
  publisherEvidenceRunId?: string | null;
  evidenceDigest?: string | null;
  modelDigest?: string | null;
  supportingSourceIds?: string[];
  coverageSummary?: EvidenceCoverageSummary | null;
  comparability?: ForecastComparabilityRecord | null;
  limits?: string[];
  budgetState?: EvidenceAcquisitionBudgetState | null;
  review?: EvidenceAcquisitionReviewInfo | null;
  reasons?: string[];
}): EvidenceAcquisitionMetadata {
  return {
    mode: input.mode,
    tier: input.tier,
    status: input.status,
    publisher_evidence_run_id: input.publisherEvidenceRunId ?? null,
    evidence_digest: input.evidenceDigest ?? null,
    model_digest: input.modelDigest ?? null,
    supporting_source_ids: input.supportingSourceIds ?? [],
    coverage_summary: input.coverageSummary ?? null,
    comparability: input.comparability ?? null,
    limits: input.limits ?? [],
    budget_state: input.budgetState ?? null,
    review: input.review ?? null,
    reasons: [...new Set(input.reasons ?? [])],
  };
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/**
 * Explicit scope/unit/period comparability record for an external forecast or
 * recorded reference against the adopted internal S1 projection. Numeric gaps
 * are recorded only when the hard checks (geography/period/unit) do not fail;
 * scope unknown is surfaced as partially comparable with gap evidence.
 */
export function buildForecastComparability(input: {
  internalGeography: string | null;
  internalSizeUsd: number | null;
  internalCagrPct: number | null;
  internalBaseYear?: number | null;
  internalTargetYear: number | null;
  internalUnit?: string;
  internalMarketScope?: string | null;
  external: {
    sourceLabel?: string | null;
    sourceUrl?: string | null;
    sizeUsd?: number | null;
    cagrPct?: number | null;
    baseYear?: number | null;
    targetYear?: number | null;
    geography?: string | null;
    unit?: string | null;
    marketScope?: string | null;
  } | null;
}): ForecastComparabilityRecord {
  const internal = {
    geography: input.internalGeography ?? null,
    size_usd_b:
      typeof input.internalSizeUsd === "number" && Number.isFinite(input.internalSizeUsd)
        ? input.internalSizeUsd
        : null,
    cagr_pct:
      typeof input.internalCagrPct === "number" && Number.isFinite(input.internalCagrPct)
        ? input.internalCagrPct
        : null,
    base_year: input.internalBaseYear ?? 2026,
    target_year:
      typeof input.internalTargetYear === "number" && Number.isFinite(input.internalTargetYear)
        ? Math.round(input.internalTargetYear)
        : null,
    unit: input.internalUnit ?? "usd_b",
    market_scope: input.internalMarketScope ?? null,
  };
  const extInput = input.external;
  if (!extInput) {
    return {
      status: "unavailable",
      numeric_comparison_allowed: false,
      checks: [
        {
          key: "geography",
          comparable: null,
          internal: internal.geography,
          external: null,
          reason: "no_external_forecast",
        },
        {
          key: "scope",
          comparable: null,
          internal: internal.market_scope,
          external: null,
          reason: "no_external_forecast",
        },
        { key: "unit", comparable: null, internal: internal.unit, external: null, reason: "no_external_forecast" },
        {
          key: "period",
          comparable: null,
          internal: internal.target_year?.toString() ?? null,
          external: null,
          reason: "no_external_forecast",
        },
      ],
      internal,
      external: null,
      gaps: {},
      conflicts: [],
      reasons: ["no_external_forecast"],
    };
  }
  const external = {
    source_label: extInput.sourceLabel ?? null,
    source_url: extInput.sourceUrl ?? null,
    geography: extInput.geography ?? null,
    size_usd_b: typeof extInput.sizeUsd === "number" && Number.isFinite(extInput.sizeUsd) ? extInput.sizeUsd : null,
    cagr_pct: typeof extInput.cagrPct === "number" && Number.isFinite(extInput.cagrPct) ? extInput.cagrPct : null,
    base_year:
      typeof extInput.baseYear === "number" && Number.isFinite(extInput.baseYear)
        ? Math.round(extInput.baseYear)
        : null,
    target_year:
      typeof extInput.targetYear === "number" && Number.isFinite(extInput.targetYear)
        ? Math.round(extInput.targetYear)
        : null,
    unit: extInput.unit ?? "usd_b",
    market_scope: extInput.marketScope ?? null,
  };
  const reasons: string[] = [];

  let geography: boolean | null;
  let geographyReason: string | undefined;
  if (!internal.geography || !external.geography) {
    geography = null;
    geographyReason = "geography_missing";
  } else if (internal.geography.trim().toLowerCase() === external.geography.trim().toLowerCase()) {
    geography = true;
  } else {
    geography = false;
    geographyReason = "geography_mismatch";
  }

  let scope: boolean | null;
  let scopeReason: string | undefined;
  const iScope = internal.market_scope?.trim().toLowerCase() ?? "";
  const eScope = external.market_scope?.trim().toLowerCase() ?? "";
  if (!iScope || !eScope) {
    scope = null;
    scopeReason = "scope_unconfirmed";
  } else if (iScope === eScope || iScope.includes(eScope) || eScope.includes(iScope)) {
    scope = true;
  } else {
    scope = null;
    scopeReason = "scope_differs_or_unconfirmed";
  }

  let unit: boolean | null;
  let unitReason: string | undefined;
  if (internal.unit.toLowerCase() === external.unit.toLowerCase()) unit = true;
  else {
    unit = false;
    unitReason = "unit_mismatch";
  }

  let period: boolean | null;
  let periodReason: string | undefined;
  if (internal.target_year === null || external.target_year === null) {
    period = null;
    periodReason = "target_year_missing";
  } else if (internal.target_year !== external.target_year) {
    period = false;
    periodReason = "target_year_mismatch";
  } else if (internal.base_year !== null && external.base_year !== null && internal.base_year !== external.base_year) {
    period = false;
    periodReason = "base_year_mismatch";
  } else {
    period = true;
  }

  for (const [key, value, reason] of [
    ["geography", geography, geographyReason],
    ["scope", scope, scopeReason],
    ["unit", unit, unitReason],
    ["period", period, periodReason],
  ] as const) {
    if (value === null && reason) reasons.push(reason);
    if (value === false && reason) reasons.push(reason);
  }

  const hardMismatch = geography === false || unit === false || period === false;
  const numericAllowed = !hardMismatch;
  let status: ForecastComparabilityRecord["status"];
  if (hardMismatch) status = "not_comparable";
  else if (geography === true && scope === true && unit === true && period === true) status = "comparable";
  else status = "partially_comparable";

  const gaps: ForecastComparabilityRecord["gaps"] = {};
  const conflicts: ForecastComparabilityRecord["conflicts"] = [];
  if (numericAllowed) {
    if (internal.size_usd_b !== null && internal.size_usd_b > 0 && external.size_usd_b !== null) {
      const sizeGap = round((external.size_usd_b / internal.size_usd_b - 1) * 100, 1);
      gaps.size_gap_pct = sizeGap;
      if (Math.abs(sizeGap) > 10) {
        conflicts.push({
          kind: "size",
          severity: "review",
          value: sizeGap,
          detail_key: "external_forecast_size_gap",
        });
      }
    }
    if (internal.cagr_pct !== null && external.cagr_pct !== null) {
      const cagrGap = round(external.cagr_pct - internal.cagr_pct, 2);
      gaps.cagr_gap_pct_points = cagrGap;
      if (Math.abs(internal.cagr_pct) > 0.001) {
        gaps.cagr_relative_gap_pct = round((cagrGap / Math.abs(internal.cagr_pct)) * 100, 1);
      }
      if (Math.abs(cagrGap) > 1) {
        conflicts.push({
          kind: "cagr",
          severity: "review",
          value: cagrGap,
          detail_key: "external_forecast_cagr_gap",
        });
      }
    }
  }

  return {
    status,
    numeric_comparison_allowed: numericAllowed,
    checks: [
      {
        key: "geography",
        comparable: geography,
        internal: internal.geography,
        external: external.geography,
        ...(geographyReason ? { reason: geographyReason } : {}),
      },
      {
        key: "scope",
        comparable: scope,
        internal: internal.market_scope,
        external: external.market_scope,
        ...(scopeReason ? { reason: scopeReason } : {}),
      },
      {
        key: "unit",
        comparable: unit,
        internal: internal.unit,
        external: external.unit,
        ...(unitReason ? { reason: unitReason } : {}),
      },
      {
        key: "period",
        comparable: period,
        internal: internal.target_year?.toString() ?? null,
        external: external.target_year?.toString() ?? null,
        ...(periodReason ? { reason: periodReason } : {}),
      },
    ],
    internal,
    external,
    gaps,
    conflicts,
    reasons: [...new Set(reasons)],
  };
}

export const EVIDENCE_FAILURE_CATEGORIES = [
  "provider_quota_exhausted",
  "provider_rate_limited",
  "provider_config_error",
  "publisher_restricted",
  "publisher_unavailable",
  "extraction_parse_failure",
  "schema_conflict_rejected",
  "unsupported_geography_scope",
  "human_rejected",
  "budget_exhausted",
  "unknown",
] as const;
export type EvidenceFailureCategory = (typeof EVIDENCE_FAILURE_CATEGORIES)[number];

/**
 * Distinguish failure classes so a provider quota/config error never
 * auto-degrades into a legacy or thin publish. Provider failures preserve the
 * prior protected version and report their actual cause.
 */
export function classifyEvidenceFailure(error: unknown): {
  category: EvidenceFailureCategory;
  retryable: boolean;
  preserves_prior_version: true;
  remediation_key: string;
} {
  const message = (error instanceof Error ? error.message : String(error ?? "")).toLowerCase();
  const quota =
    /(credit|quota|insufficient|billing|exhaust)/.test(message) && (/429/.test(message) || /401|403/.test(message));
  if (quota || /no credits remaining|credit balance/.test(message)) {
    return {
      category: "provider_quota_exhausted",
      retryable: false,
      preserves_prior_version: true,
      remediation_key: "remediation.provider_quota",
    };
  }
  if (/llm http 429|rate limited|too many requests/.test(message)) {
    return {
      category: "provider_rate_limited",
      retryable: true,
      preserves_prior_version: true,
      remediation_key: "remediation.provider_rate_limit",
    };
  }
  if (/not[_ ]configured|misconfigur|api key|unauthorized|forbidden/.test(message)) {
    return {
      category: "provider_config_error",
      retryable: false,
      preserves_prior_version: true,
      remediation_key: "remediation.provider_config",
    };
  }
  if (/robots_disallowed|robots|restricted|paywall|login required/.test(message)) {
    return {
      category: "publisher_restricted",
      retryable: false,
      preserves_prior_version: true,
      remediation_key: "remediation.publisher_restricted",
    };
  }
  if (/timeout|inaccessible|http_error|connection_failed|unavailable/.test(message)) {
    return {
      category: "publisher_unavailable",
      retryable: true,
      preserves_prior_version: true,
      remediation_key: "remediation.publisher_unavailable",
    };
  }
  if (/budget|page_budget|time_budget/.test(message)) {
    return {
      category: "budget_exhausted",
      retryable: true,
      preserves_prior_version: true,
      remediation_key: "remediation.budget",
    };
  }
  if (/unparseable|parse|extract/.test(message)) {
    return {
      category: "extraction_parse_failure",
      retryable: true,
      preserves_prior_version: true,
      remediation_key: "remediation.parse",
    };
  }
  if (/conflict|schema|invalid_sourced_model|matrix_inconsistent/.test(message)) {
    return {
      category: "schema_conflict_rejected",
      retryable: false,
      preserves_prior_version: true,
      remediation_key: "remediation.schema_conflict",
    };
  }
  if (/unsupported|geography|domestic|global/.test(message)) {
    return {
      category: "unsupported_geography_scope",
      retryable: false,
      preserves_prior_version: true,
      remediation_key: "remediation.geography",
    };
  }
  if (/reject/.test(message)) {
    return {
      category: "human_rejected",
      retryable: false,
      preserves_prior_version: true,
      remediation_key: "remediation.human_reject",
    };
  }
  return {
    category: "unknown",
    retryable: false,
    preserves_prior_version: true,
    remediation_key: "remediation.unknown",
  };
}

interface ParsedAmount {
  value_usd_b: number;
  raw_amount: number;
  unit: "billion" | "million";
  year: number | null;
  raw: string;
}

export function extractEvidenceAmounts(text: string): ParsedAmount[] {
  const out: ParsedAmount[] = [];
  const pattern = /(?:USD|US\$|\$)\s*([\d,]+(?:\.\d+)?)\s*(billion|million|bn|mn|b)\b/gi;
  for (const match of text.matchAll(pattern)) {
    const rawAmount = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) continue;
    const unitRaw = match[2].toLowerCase();
    const unit = unitRaw === "million" || unitRaw === "mn" ? "million" : "billion";
    const value = unit === "million" ? rawAmount / 1000 : rawAmount;
    if (!Number.isFinite(value) || value <= 0 || value > 1e9) continue;
    const index = match.index ?? 0;
    const window = text.slice(Math.max(0, index - 80), Math.min(text.length, index + match[0].length + 80));
    const yearMatch = window.match(/\b(20[2-3]\d)\b/);
    out.push({
      value_usd_b: value,
      raw_amount: rawAmount,
      unit,
      year: yearMatch ? Number(yearMatch[1]) : null,
      raw: match[0],
    });
  }
  return out;
}

function extractReportedCagr(text: string): number | null {
  const percentPatterns = [
    /CAGR\s*(?:of\s*)?([\d.]+)\s*%/i,
    /([\d.]+)\s*%\s*(?:CAGR|annually|per year|growth)/i,
    /([\d.]+)\s*%\s*(?:\uC758\s*)?(?:\uC5F0\uD3C9\uADE0|CAGR)/i,
  ];
  for (const pattern of percentPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const pct = Number(match[1]);
    if (Number.isFinite(pct) && pct > 0.1 && pct < 99) return pct / 100;
  }
  return null;
}

function normalizedToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function validHttpUrl(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    if (!/^https?:$/.test(url.protocol)) return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function candidateKey(parts: Array<string | number | null | undefined>): string {
  return createHash("sha256")
    .update(parts.map((part) => String(part ?? "")).join("\u0000"))
    .digest("hex")
    .slice(0, 24);
}

function pageText(page: PublisherPageEvidence): string {
  return [...(page.overview_excerpts ?? []), ...(page.tables ?? []).flatMap((table) => [table.header, ...table.rows])]
    .join("\n")
    .slice(0, 8000);
}

function metricFromPage(page: PublisherPageEvidence): SupportingSourceMetric[] {
  const text = pageText(page);
  const amounts = extractEvidenceAmounts(text);
  const metrics: SupportingSourceMetric[] = [];
  for (const amount of amounts.slice(0, 2)) {
    metrics.push({
      label: amount.year ? `Market size (${amount.year})` : "Market size",
      value: round(amount.value_usd_b, 4),
      unit: "USD billion",
      basis: "reported",
    });
  }
  const cagr = extractReportedCagr(text);
  if (cagr !== null) metrics.push({ label: "Reported CAGR", value: round(cagr, 4), unit: "ratio", basis: "reported" });
  return metrics.slice(0, 4);
}

function pageReferenceYear(page: PublisherPageEvidence): number {
  const text = pageText(page);
  const amounts = extractEvidenceAmounts(text);
  const withYear = amounts.find((amount) => amount.year !== null);
  if (withYear?.year) return withYear.year;
  const anyYear = text.match(/\b(20[2-3]\d)\b/);
  if (anyYear) return Number(anyYear[1]);
  if (page.fetched_at) {
    const year = Number(page.fetched_at.slice(0, 4));
    if (Number.isInteger(year) && year >= 1900 && year <= 2200) return year;
  }
  return 2026;
}

/**
 * Stage structured supporting-source candidates in the review payload without
 * any pre-approval write to `market_supporting_source`.
 */
export function deriveSupportingSourceCandidates(input: {
  evidence: PublisherSeriesEvidence | null;
  externalReference?: {
    source_label?: string | null;
    source_url?: string | null;
    target_year?: number | null;
    external_size_b?: number | null;
    external_cagr_pct?: number | null;
    market_geography?: string | null;
    market_scope?: string | null;
  } | null;
  existingSources?: Array<{
    source_url?: string | null;
    source_label?: string | null;
    geography?: string | null;
    reference_year?: number | null;
  }>;
  primaryUrl?: string | null;
}): SupportingSourceCandidate[] {
  const out: SupportingSourceCandidate[] = [];
  const seen = new Set<string>();
  const existingKeys = new Set(
    (input.existingSources ?? []).map((source) =>
      [
        canonicalCandidateUrl(source.source_url ?? ""),
        (source.geography ?? "").toLowerCase(),
        source.reference_year ?? "",
      ].join("|"),
    ),
  );
  const add = (candidate: SupportingSourceCandidate, dedupeKey: string) => {
    if (seen.has(dedupeKey) || existingKeys.has(dedupeKey)) return;
    seen.add(dedupeKey);
    out.push(candidate);
  };

  const primaryUrl = canonicalCandidateUrl(input.primaryUrl ?? "");
  const evidence = input.evidence;
  for (const page of evidence?.pages ?? []) {
    if (page.status !== "evidence_found") continue;
    if (page.level === "world") continue;
    if (page.level !== "region" && page.level !== "country" && page.level !== "domestic") continue;
    const url = validHttpUrl(page.url);
    if (!url || canonicalCandidateUrl(url) === primaryUrl) continue;
    const metrics = metricFromPage(page);
    if (metrics.length === 0) continue;
    if (metrics.length === 1 && metrics[0].label === "Reported CAGR") continue;
    const refYear = pageReferenceYear(page);
    const geography = page.geography.slice(0, 300);
    const key = `${canonicalCandidateUrl(url)}|${geography.toLowerCase()}|${refYear}`;
    add(
      {
        candidate_key: candidateKey(["publisher_evidence", url, geography, refYear]),
        origin: "publisher_evidence",
        candidate: {
          source_label: `${evidence?.publisher ?? "Publisher"} — ${geography}`,
          source_url: url,
          reference_year: refYear,
          geography,
          market_scope: `${geography} market coverage reported in the ${evidence?.publisher ?? "publisher"} ${
            evidence?.edition ?? "report"
          } edition`,
          metrics,
          limitations: "Unconfirmed public publisher excerpt; confirm market scope and units before recording.",
        },
        rationale: "Publisher evidence page is outside the adopted world anchor and can support a distinct scope.",
      },
      key,
    );
  }

  const external = input.externalReference;
  if (external && external.source_url && external.source_label) {
    const url = validHttpUrl(external.source_url);
    if (url && canonicalCandidateUrl(url) !== primaryUrl) {
      const metrics: SupportingSourceMetric[] = [];
      if (typeof external.external_size_b === "number" && external.external_size_b > 0) {
        metrics.push({
          label: "Market size",
          value: round(external.external_size_b, 4),
          unit: "USD billion",
          basis: "calculated",
          calculation:
            "Stated reference CAGR converts base/target sizes when only the implied rate was recorded; verify the reference figure before use.",
        });
      }
      if (typeof external.external_cagr_pct === "number" && external.external_cagr_pct > 0) {
        metrics.push({
          label: "CAGR",
          value: round(external.external_cagr_pct / 100, 4),
          unit: "ratio",
          basis: "reported",
        });
      }
      if (metrics.length > 0) {
        const refYear =
          typeof external.target_year === "number" && Number.isInteger(external.target_year)
            ? external.target_year
            : 2026;
        const geography = (external.market_geography ?? "global").slice(0, 300);
        const key = `${canonicalCandidateUrl(url)}|${geography.toLowerCase()}|${refYear}`;
        add(
          {
            candidate_key: candidateKey(["external_reference", url, geography, refYear]),
            origin: "external_reference",
            candidate: {
              source_label: external.source_label.slice(0, 300),
              source_url: url,
              reference_year: refYear,
              geography,
              market_scope: (
                external.market_scope ?? "Recorded external market reference; scope must be confirmed"
              ).slice(0, 2000),
              metrics,
              limitations:
                "Recorded external reference figure; confirm scope, unit and year before accepting as supporting evidence.",
            },
            rationale:
              "External reference is separate from the adopted primary anchor and is staged for analyst review.",
          },
          key,
        );
      }
    }
  }
  return out.slice(0, 20);
}

function canonicalCandidateUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    let path = url.pathname.replace(/\/+$/, "");
    if (!path) path = "/";
    return `${url.protocol}//${url.hostname}${path}${url.search}`;
  } catch {
    return value.trim();
  }
}

function findRegionForGeography(
  regions: Array<{ code: string; label?: string | null }>,
  geography: string,
): { code: string; label?: string | null } | null {
  const geo = normalizedToken(geography);
  if (!geo) return null;
  const exact = regions.find(
    (region) => normalizedToken(region.code) === geo || (region.label ? normalizedToken(region.label) === geo : false),
  );
  if (exact) return exact;
  const aliases: Array<[RegExp, RegExp]> = [
    [/^(asia|apac|asiapacific)/, /(asia|apac)/],
    [/^(northamerica|north(america)?)$/, /north/],
    [/^europe$/, /europe/],
    [/^(latinamerica|latam|southamerica)$/, /(latin|latam|southamerica)/],
    [/^(middleeast|mea|middleeastandafrica|africa)$/, /(mea|middleeast|africa)/],
    [/^china$/, /china/],
    [/^india$/, /india/],
    [/^japan$/, /japan/],
    [/^southkorea$|^korea$/, /(korea|southkorea)/],
  ];
  for (const [geoPattern, codePattern] of aliases) {
    if (!geoPattern.test(geo)) continue;
    const hit = regions.find(
      (region) =>
        codePattern.test(normalizedToken(region.code)) ||
        (region.label ? codePattern.test(normalizedToken(region.label)) : false),
    );
    if (hit) return hit;
  }
  const substring = regions.find(
    (region) =>
      normalizedToken(region.code).includes(geo) ||
      geo.includes(normalizedToken(region.code)) ||
      (region.label
        ? normalizedToken(region.label).includes(geo) || geo.includes(normalizedToken(region.label))
        : false),
  );
  return substring ?? null;
}

function validKey(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : "region";
}

/**
 * Deterministically derive a sourced regional model draft from public
 * publisher evidence observations and the pipeline's base matrix. Never
 * fabricates an observation: when regions, segments or residual arithmetic do
 * not satisfy the ADR-0232 builder, returns `{ok:false, reason}` and the
 * analyst stages a model explicitly.
 */
export function deriveSourcedModelFromEvidence(input: {
  baseVersionNo: number;
  runId: string;
  evidence: PublisherSeriesEvidence;
  baseMatrix: Pick<SizingMatrix, "regions" | "segments" | "baseline2026" | "cagrBase"> & {
    anchor?: { total?: number };
  };
  primary: { label: string; url: string | null; cagr: number | null; targetYear: number | null };
}): DerivedSourcedModelResult {
  const { evidence, baseMatrix } = input;
  const primaryUrl = validHttpUrl(input.primary.url);
  if (!primaryUrl) return { ok: false, reason: "primary_url_unavailable" };
  const anchorTotal = input.baseMatrix.anchor?.total;
  if (typeof anchorTotal !== "number" || !Number.isFinite(anchorTotal) || anchorTotal <= 0) {
    return { ok: false, reason: "anchor_total_unavailable" };
  }
  const globalCagr =
    typeof input.primary.cagr === "number" &&
    Number.isFinite(input.primary.cagr) &&
    input.primary.cagr > -0.99 &&
    input.primary.cagr <= 3
      ? input.primary.cagr
      : null;
  if (globalCagr === null) return { ok: false, reason: "anchor_cagr_unavailable" };
  const forecastYear = Math.max(
    2027,
    input.primary.targetYear && input.primary.targetYear > 2026 ? input.primary.targetYear : 2031,
  );
  const years = forecastYear - 2026;
  const worldForecast = anchorTotal * (1 + globalCagr) ** years;

  const baseRegions = (baseMatrix.regions ?? [])
    .filter((region) => typeof region === "object" && region !== null)
    .map((region) => ({
      code: String(region.code ?? ""),
      label: typeof region.label === "string" ? region.label : null,
    }))
    .filter((region) => region.code.length > 0);
  if (baseRegions.length < 1) return { ok: false, reason: "base_regions_unavailable" };

  const observed = new Map<
    string,
    {
      region: { code: string; label?: string | null };
      page: PublisherPageEvidence;
      base: number;
      forecast: number;
      cagr: number | null;
      geography: string;
    }
  >();
  for (const page of evidence.pages ?? []) {
    if (page.status !== "evidence_found") continue;
    if (page.level === "world") continue;
    if (page.level !== "region" && page.level !== "country" && page.level !== "domestic") continue;
    if (page.geography && /^world(wide)?$/i.test(page.geography.trim())) continue;
    const region = findRegionForGeography(baseRegions, page.geography);
    if (!region || observed.has(region.code)) continue;
    const text = pageText(page);
    const amounts = extractEvidenceAmounts(text);
    const baseAmount =
      amounts.find((amount) => amount.year === 2026) ?? amounts.find((amount) => amount.year === null) ?? amounts[0];
    if (!baseAmount || !Number.isFinite(baseAmount.value_usd_b) || baseAmount.value_usd_b <= 0) continue;
    const forecastAmount = amounts.find(
      (amount) => amount.year !== null && amount.year > 2026 && amount.value_usd_b > 0,
    );
    const reportedCagr = extractReportedCagr(text);
    const cagr = reportedCagr ?? null;
    const base = round(baseAmount.value_usd_b, 6);
    const forecast =
      forecastAmount && forecastAmount.year === forecastYear
        ? round(forecastAmount.value_usd_b, 6)
        : round(base * (1 + (cagr ?? globalCagr)) ** years, 6);
    if (!Number.isFinite(forecast) || forecast <= 0) continue;
    observed.set(region.code, {
      region,
      page,
      base,
      forecast,
      cagr,
      geography: (region.label ?? page.geography).slice(0, 300),
    });
  }
  if (observed.size < 1) return { ok: false, reason: "no_comparable_regional_observations" };

  const matchedBaseSum = [...observed.values()].reduce((sum, item) => sum + item.base, 0);
  const matchedForecastSum = [...observed.values()].reduce((sum, item) => sum + item.forecast, 0);
  const residualBase = round(anchorTotal - matchedBaseSum, 6);
  const residualForecast = round(worldForecast - matchedForecastSum, 6);
  if (residualBase <= 0 || residualForecast <= 0) return { ok: false, reason: "residual_not_positive" };
  const residualRegion = baseRegions.find((region) => !observed.has(region.code)) ?? {
    code: "rest_of_world",
    label: "Rest of world",
  };

  const segmentRows = (baseMatrix.segments ?? [])
    .filter((segment) => typeof segment === "object" && segment !== null)
    .map((segment) => ({
      code: String(segment.code ?? ""),
      label: typeof segment.label === "string" ? segment.label : String(segment.code ?? ""),
    }))
    .filter((segment) => segment.code.length > 0);
  if (segmentRows.length < 2) return { ok: false, reason: "insufficient_segments" };
  const baseline = baseMatrix.baseline2026 ?? {};
  const regionCodes = Object.keys(baseline);
  const segmentBaseTotals = segmentRows.map((segment) => {
    let total = 0;
    for (const regionCode of regionCodes) {
      const value = baseline[regionCode]?.[segment.code];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) total += value;
    }
    return total;
  });
  const baseGrand = segmentBaseTotals.reduce((sum, value) => sum + value, 0);
  if (baseGrand <= 0) return { ok: false, reason: "segment_baseline_unavailable" };
  const shares = segmentBaseTotals.map((value) => round((value / baseGrand) * 100, 4));
  const shareSumBeforeAdjust = shares.reduce((sum, value) => sum + value, 0);
  const lastIndex = shares.length - 1;
  shares[lastIndex] = round(shares[lastIndex] + (100 - shareSumBeforeAdjust), 4);
  if (shares.some((value) => value <= 0 || value >= 100)) return { ok: false, reason: "invalid_segment_shares" };
  const segments = segmentRows.map((segment, index) => ({
    code: validKey(segment.code),
    label: segment.label.slice(0, 300),
    share_pct: shares[index],
    // The adopted world anchor's growth is the single world-total SSOT; the
    // base matrix's per-segment cell rates are not averaged into the model.
    forecast_cagr: round(globalCagr, 6),
  }));
  if (new Set(segments.map((segment) => segment.code)).size !== segments.length) {
    return { ok: false, reason: "segment_code_collision" };
  }

  const sources: Array<Record<string, unknown>> = [
    {
      key: "world",
      label: input.primary.label.slice(0, 300),
      url: primaryUrl,
      disposition: "adopted",
      scope: "Adopted primary market definition (S1 world anchor)",
      reason: "Single adopted primary source for the S1 anchor and global growth.",
      estimate_usd_b: round(anchorTotal, 6),
      estimate_year: 2026,
    },
  ];
  const regions: Array<Record<string, unknown>> = [];
  const observations: Array<Record<string, unknown>> = [];
  const subtractBaseTerms: Array<Record<string, unknown>> = [];
  const subtractForecastTerms: Array<Record<string, unknown>> = [];
  for (const [regionCode, item] of observed) {
    const sourceKey = validKey(`ev_${regionCode}`);
    if (sourceKey === "world" || sources.some((source) => source.key === sourceKey)) {
      return { ok: false, reason: "source_key_collision" };
    }
    const pageUrl = validHttpUrl(item.page.url);
    if (!pageUrl) continue;
    const sourceScope = `${item.geography} regional market reported in ${evidence.edition}`;
    sources.push({
      key: sourceKey,
      label: `${evidence.publisher} — ${item.geography}`.slice(0, 300),
      url: pageUrl,
      disposition: "comparison",
      scope: sourceScope.slice(0, 2000),
      reason: "Public publisher evidence page observed for the regional split; source-native value kept.",
      estimate_usd_b: item.base,
      estimate_year: 2026,
    });
    regions.push({
      code: validKey(regionCode),
      label: (item.region.label ?? item.geography).slice(0, 300),
      allocation: "fixed",
      base_terms: [{ source_key: sourceKey, year: 2026, usd_b: item.base, operation: "add" }],
      forecast_terms: [{ source_key: sourceKey, year: forecastYear, usd_b: item.forecast, operation: "add" }],
      forecast_year: forecastYear,
      rationale: "Published regional endpoint retained as reported evidence.",
    });
    observations.push({
      id: validKey(`obs_${regionCode}`),
      source_key: sourceKey,
      geography: item.geography,
      market_scope: sourceScope.slice(0, 2000),
      market_definition: sourceScope.slice(0, 300),
      basis: "reported",
      currency: "USD",
      base_year: 2026,
      base_usd_b: item.base,
      forecast_year: forecastYear,
      forecast_usd_b: item.forecast,
      ...(item.cagr !== null ? { reported_cagr: round(item.cagr, 6) } : {}),
      model_region_code: validKey(regionCode),
      note: "Extracted from a public publisher evidence excerpt; confirm scope and unit in review.",
    });
    subtractBaseTerms.push({ source_key: sourceKey, year: 2026, usd_b: item.base, operation: "subtract" });
    subtractForecastTerms.push({
      source_key: sourceKey,
      year: forecastYear,
      usd_b: item.forecast,
      operation: "subtract",
    });
  }
  if (regions.length === 0) return { ok: false, reason: "no_comparable_regional_observations" };
  const residualCode = validKey(residualRegion.code);
  if (regions.some((region) => region.code === residualCode)) {
    return { ok: false, reason: "residual_region_collision" };
  }
  regions.push({
    code: residualCode,
    label: (residualRegion.label ?? "Rest of world").slice(0, 300),
    allocation: "relative",
    residual: true,
    base_terms: [
      { source_key: "world", year: 2026, usd_b: round(anchorTotal, 6), operation: "add" },
      ...subtractBaseTerms,
    ],
    forecast_terms: [
      { source_key: "world", year: forecastYear, usd_b: round(worldForecast, 6), operation: "add" },
      ...subtractForecastTerms,
    ],
    forecast_year: forecastYear,
    rationale: "Explicit residual complement of the world anchor after observed regional endpoints.",
  });

  const rawModel = {
    base_version_no: input.baseVersionNo,
    publisher_evidence_run_id: input.runId,
    anchor_source_key: "world",
    global_cagr: round(globalCagr, 6),
    world_forecast_usd_b: round(worldForecast, 6),
    normalization_year: forecastYear,
    sources,
    segments,
    regions,
    geographic_observations: observations,
  };
  const parsed = sourcedRegionalModelSchema.safeParse(rawModel);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "model_validation_failed",
      detail: parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .slice(0, 4)
        .join("; "),
    };
  }
  const built = buildSourcedRegionalMatrix(parsed.data, baseMatrix as SizingMatrix);
  if ("error" in built) return { ok: false, reason: "model_build_failed", detail: built.error };
  return { ok: true, model: parsed.data };
}
