"use client";

// S1ReferenceBanner — shared read-only S1 baseline status banner (design
// 2026-12-15-s2-s1-version-linkage-design D-5/D-8/D-11, DEC-20261215-05).
// Phase 1 is read-only: no rebase action, no gate 409 acknowledgement flow.
// It renders the compute-on-read GET /api/opportunities/[id]/s1-reference
// contract as one of six states: current, stale, derivation_stale,
// inconsistent, legacy, unset. Every visible string resolves through the
// s1Reference catalog namespace (ko/en parity, ADR-0184); colour is never the
// only state signal (text chip + label accompany it).
import { useTranslations } from "next-intl";

export type S1ReferenceResolution =
  "artifact_pin" | "opportunity_pin" | "entry_market_mirror" | "derived_latest" | "name_fallback" | "unset";

export interface S1ReferencePin {
  version_id: string | null;
  analysis_id: string | null;
  version_no: number | null;
  resolution: S1ReferenceResolution;
  derived?: boolean;
  pin_discarded?: boolean;
  inconsistent?: boolean;
  industry_id?: string | null;
  industry_name?: string | null;
  data_confidence_grade?: string | null;
  chain_hops?: number | null;
  completed_at?: string | null;
  entry_market_mirror_version_id?: string | null;
}

export interface S1ReferenceImpactDiff {
  version_id?: { old: string | null; new: string | null; changed: boolean };
  analysis_id?: { old: string | null; new: string | null; changed: boolean };
  version_no?: { old: number | null; new: number | null; changed: boolean };
  anchor_total_usd_b?: {
    old: number | null;
    new: number | null;
    delta?: number | null;
    delta_pct?: number | null;
    changed: boolean;
  };
  cagr_pct?: {
    old: number | null;
    new: number | null;
    old_basis?: string | null;
    new_basis?: string | null;
    changed: boolean;
  };
  market_geography?: { old: string | null; new: string | null; changed: boolean };
  confidence_grade?: { old: string | null; new: string | null; changed: boolean };
  chain_hops?: { old: number | null; new: number | null; changed: boolean };
  unit_basis?: { old: string | null; new: string | null; changed: boolean };
  segment_axis?: {
    old_regions: string[];
    new_regions: string[];
    old_segments: string[];
    new_segments: string[];
    changed: boolean;
  };
  material?: boolean;
  changed_fields?: string[];
}

export interface S1ReferenceAffected {
  kind: string;
  id: string;
  s1_sizing_version_id: string | null;
  entry_market_derivation_hash?: string | null;
  stale: boolean;
  derivation_stale?: boolean;
  material?: boolean;
  legacy?: boolean;
  archived?: boolean;
}

export interface S1ReferenceData {
  opportunity_pin: S1ReferencePin;
  entry_market_mirror?: {
    exists: boolean;
    version_id: string | null;
    sizing_version_id?: string | null;
    consistent: boolean;
  } | null;
  consistent?: boolean;
  latest: {
    version_id: string;
    analysis_id?: string;
    version_no: number;
    completed_at?: string | null;
    industry_id?: string | null;
    data_confidence_grade?: string | null;
  } | null;
  stale: boolean;
  derivation_stale?: boolean;
  derivation_stale_reasons?: string[];
  impact_diff: S1ReferenceImpactDiff | null;
  affected?: S1ReferenceAffected[];
  legacy: boolean;
}

export type S1ReferenceState = "current" | "stale" | "derivation_stale" | "inconsistent" | "legacy" | "unset";

const AFFECTED_KINDS = new Set([
  "opportunity",
  "entry_market",
  "route_decision",
  "brownfield_target",
  "opportunity_sketch_version",
  "business_case_model",
  "gate_decision",
]);

/** Derive the banner's primary state from the s1-reference read contract. */
export function resolveS1ReferenceState(data: S1ReferenceData | null | undefined): S1ReferenceState | null {
  if (!data) return null;
  const pin = data.opportunity_pin;
  const hasPinnedVersion = pin?.version_id != null || pin?.version_no != null;
  if (data.legacy) return "legacy";
  if (!hasPinnedVersion || pin?.resolution === "unset") return "unset";
  if (data.stale) return "stale";
  if (data.derivation_stale) return "derivation_stale";
  if (data.consistent === false || pin?.inconsistent === true) return "inconsistent";
  return "current";
}

function numText(v: number | null | undefined, digits = 2): string {
  return typeof v === "number" && Number.isFinite(v) ? v.toFixed(digits) : "—";
}

function rawText(v: string | null | undefined): string {
  return v && v.trim().length > 0 ? v : "—";
}

export function S1ReferenceBanner({
  data,
  className = "",
}: {
  data: S1ReferenceData | null | undefined;
  className?: string;
}) {
  const t = useTranslations("s1Reference");
  const state = resolveS1ReferenceState(data);
  if (!data || !state) return null;

  const pin = data.opportunity_pin;
  const pinNo = pin?.version_no ?? null;
  const latestNo = data.latest?.version_no ?? null;
  const diff = data.impact_diff;
  const mirrorNo =
    data.entry_market_mirror?.version_id != null
      ? data.entry_market_mirror.version_id
      : pin?.entry_market_mirror_version_id != null
        ? pin.entry_market_mirror_version_id
        : null;

  const geoLabel = (v: string | null | undefined): string => {
    if (v === "domestic") return t("geoDomestic");
    if (v === "global") return t("geoGlobal");
    return rawText(v);
  };

  const kindLabel = (kind: string): string => (AFFECTED_KINDS.has(kind) ? t(`kind.${kind}` as never) : kind);

  const reasonLabel = (reason: string): string => {
    const keys = new Set([
      "pin_changed",
      "derivation_missing",
      "steps_changed",
      "derivation_version_changed",
      "market_geography_changed",
      "segment_axis_changed",
      "target_scope_changed",
      "scope_changed",
      "mirror_mismatch",
      "pin_missing",
    ]);
    return keys.has(reason) ? t(`reason.${reason}` as never) : reason;
  };

  const baseChip = (
    <span className="status-chip status-info" data-testid="s1-reference-chip">
      {t("baseLabel", { version: pinNo ?? "-" })}
    </span>
  );
  const derivedChip = pin?.derived ? (
    <span className="status-chip status-not-started" data-testid="s1-reference-derived">
      {pin.resolution === "derived_latest"
        ? t("derivedLatestLabel", { version: pinNo ?? "-" })
        : t("nameFallbackLabel", { version: pinNo ?? "-" })}
    </span>
  ) : null;
  const discardedNote = pin?.pin_discarded ? (
    <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]" data-testid="s1-reference-discarded">
      {t("pinDiscardedLabel")}
    </span>
  ) : null;

  if (state === "current") {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={t("bannerLabel")}
        data-testid="s1-reference-banner"
        data-state="current"
        className={`${className} flex flex-wrap items-center gap-2 mb-2 text-[length:var(--fs-caption)]`}
      >
        {baseChip}
        {derivedChip}
        {discardedNote}
      </div>
    );
  }

  if (state === "unset") {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={t("bannerLabel")}
        data-testid="s1-reference-banner"
        data-state="unset"
        className={`${className} flex flex-wrap items-center gap-2 border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-2 text-[color:var(--muted-fg)] rounded-lg mb-2 text-[length:var(--fs-caption)]`}
      >
        <span className="status-chip status-not-started" data-testid="s1-reference-unset">
          {t("unsetLabel")}
        </span>
        {discardedNote}
      </div>
    );
  }

  if (state === "legacy") {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={t("bannerLabel")}
        data-testid="s1-reference-banner"
        data-state="legacy"
        className={`${className} flex flex-col gap-1 border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-2 text-[color:var(--muted-fg)] rounded-lg mb-2 text-[length:var(--fs-caption)]`}
      >
        <p className="m-0 flex flex-wrap items-center gap-2" data-testid="s1-reference-legacy">
          <span className="status-chip status-not-started">{t("legacyLabel")}</span>
        </p>
        {pinNo != null && (
          <p className="m-0" data-testid="s1-reference-legacy-reference">
            {t("legacyReferenceLabel", { version: pinNo })}
          </p>
        )}
      </div>
    );
  }

  const stale = data.stale === true;
  const derivationStale = data.derivation_stale === true;
  const inconsistent = data.consistent === false || pin?.inconsistent === true;
  const reasons = data.derivation_stale_reasons ?? [];
  const affected = data.affected ?? [];

  const anchorDiff = diff?.anchor_total_usd_b;
  const anchorDelta =
    anchorDiff && typeof anchorDiff.delta_pct === "number" && Number.isFinite(anchorDiff.delta_pct)
      ? ` (${anchorDiff.delta_pct >= 0 ? "+" : ""}${anchorDiff.delta_pct.toFixed(1)}%)`
      : "";
  const versionOldNo = diff?.version_no?.old ?? pinNo;
  const versionNewNo = diff?.version_no?.new ?? latestNo;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t("bannerLabel")}
      data-testid="s1-reference-banner"
      data-state={state}
      className={`${className} flex flex-col gap-1 border border-[color:var(--amber-border)] bg-[color:var(--amber-bg)] px-3 py-2 text-[color:var(--amber-fg)] rounded-lg mb-2 text-[length:var(--fs-caption)]`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {baseChip}
        {derivedChip}
        {stale && (
          <span className="status-chip status-amber" data-testid="s1-reference-stale-chip">
            <span aria-hidden="true">▲</span> {t("staleBadge")}
          </span>
        )}
      </div>

      {stale && (
        <div data-testid="s1-reference-stale">
          <p className="m-0 font-semibold text-[length:var(--fs-body)]">
            {t("staleTitle", { latest: latestNo ?? "-", base: pinNo ?? "-" })}
          </p>
          <p className="m-0">{t("staleBody")}</p>
          <ul className="sizing-note-list" data-testid="s1-reference-diff" aria-label={t("diffTitle")}>
            <li data-diff="anchor">
              <strong>{t("diffAnchor")}</strong>: {numText(anchorDiff?.old)}B → {numText(anchorDiff?.new)}B{anchorDelta}
            </li>
            <li data-diff="cagr">
              <strong>{t("diffCagr")}</strong>: {numText(diff?.cagr_pct?.old)}% → {numText(diff?.cagr_pct?.new)}%
            </li>
            <li data-diff="geography">
              <strong>{t("diffGeography")}</strong>: {geoLabel(diff?.market_geography?.old)} →{" "}
              {geoLabel(diff?.market_geography?.new)}
            </li>
            <li data-diff="confidence">
              <strong>{t("diffConfidence")}</strong>: {rawText(diff?.confidence_grade?.old)} →{" "}
              {rawText(diff?.confidence_grade?.new)}
            </li>
            <li data-diff="version">
              <strong>{t("diffVersion")}</strong>: v{versionOldNo ?? "-"} → v{versionNewNo ?? "-"}
            </li>
          </ul>
        </div>
      )}

      {derivationStale && (
        <div data-testid="s1-reference-derivation-stale">
          <p className="m-0 font-semibold">{t("derivationStaleTitle")}</p>
          <p className="m-0">{t("derivationStaleBody")}</p>
          {reasons.length > 0 && (
            <ul className="sizing-note-list" data-testid="s1-reference-derivation-reasons">
              {reasons.map((r) => (
                <li key={r}>{reasonLabel(r)}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {inconsistent && (
        <p className="m-0" data-testid="s1-reference-inconsistent">
          <strong>{t("inconsistentTitle")}</strong>{" "}
          {t("inconsistentLabel", { pin: pinNo ?? "-", mirror: mirrorNo ?? "-" })}
        </p>
      )}

      {affected.length > 0 && (
        <div data-testid="s1-reference-affected">
          <p className="m-0 font-semibold">{t("affectedLabel")}</p>
          <ul className="sizing-note-list">
            {affected.map((a) => (
              <li key={`${a.kind}:${a.id}`}>
                {kindLabel(a.kind)} <span className="tabular-nums">{a.id}</span>
                {a.s1_sizing_version_id ? ` · ${t("affectedVersionLabel", { version: a.s1_sizing_version_id })}` : ""}
                {a.stale ? ` · ${t("affectedStale")}` : ""}
                {a.legacy ? ` · ${t("affectedLegacy")}` : ""}
                {a.derivation_stale ? ` · ${t("affectedDerivationStale")}` : ""}
                {a.archived ? ` · ${t("affectedArchived")}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {discardedNote}
    </div>
  );
}
