"use client";

// S1 single-source pinning / market-geography / section-scope display views
// (design 2026-12-14-s1-single-source-pinning §10.2, §10.5, §10.6).
// Pure display components (no DB, no fetch except the explicit waiver action)
// so render tests can pin ko/en output through renderToStaticMarkup.
import type {
  SizingMatrix,
  PrimarySourcePayload,
  SourcePinningPayload,
  ConsistencyWarning,
} from "../../../lib/market-sizing.ts";
import { useTranslations } from "next-intl";
import { proseT, renderProseValue } from "../../../lib/localization/prose.ts";
import { renderProseMarkers, renderProsePlain } from "../../../lib/localization/prose-ui.ts";
import { renderMarkers } from "../../../lib/markers.ts";

const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;
const num = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "—");

export function GeographyBadge({
  matrix,
  scopeNotice,
}: {
  matrix: Pick<SizingMatrix, "marketGeography">;
  scopeNotice?: string | null;
}) {
  const ts = useTranslations("market.sizing");
  const geo = matrix.marketGeography;
  const label =
    geo === "domestic" ? ts("scope.domestic") : geo === "global" ? ts("scope.global") : ts("scope.legacyDefaultGlobal");
  const tone = geo === "domestic" ? "status-info" : geo === "global" ? "status-green" : "status-not-started";
  return (
    <div className="flex flex-wrap items-center gap-2 my-1" data-testid="market-geography-badge">
      <span className={`status-chip ${tone}`}>{label}</span>
      {geo === "domestic" && (
        <span
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
          data-testid="domestic-simplified-note"
        >
          {ts("scope.scopeNotice")}
        </span>
      )}
      {(scopeNotice === "legacy_default_global" || geo == null) && geo !== "domestic" && geo !== "global" && (
        <span
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
          data-testid="legacy-scope-notice"
        >
          {ts("scope.legacyDefaultGlobal")}
        </span>
      )}
    </div>
  );
}

export function degradationLabel(
  pinning: SourcePinningPayload,
  ts: (k: string) => string,
  tp?: unknown,
): string | null {
  const code = pinning.degradation?.code;
  if (!code) return null;
  if (code === "segment_source_divergence" || code === "segmentSourceDivergence") {
    return ts("pinning.degradation.segmentSourceDivergence");
  }
  if (code === "no_split_anywhere" || code === "noSplitAnywhere") return ts("pinning.degradation.noSplitAnywhere");
  if (code === "no_segment_source" || code === "noSegmentSource") return ts("pinning.degradation.noSegmentSource");
  return pinning.degradation?.detail ? renderProseValue(pinning.degradation.detail, proseT(tp ?? ts)) : code;
}

export function PinningStatusBadge({
  pinning,
  now,
}: {
  pinning: SourcePinningPayload | null | undefined;
  now?: number;
}) {
  const ts = useTranslations("market.sizing");
  const tp = useTranslations();
  if (!pinning) return null;
  const state = pinning.state;
  const label =
    state === "pinned"
      ? ts("pinning.status.pinned")
      : state === "degraded"
        ? ts("pinning.status.degraded")
        : state === "unpinned"
          ? ts("pinning.status.unpinned")
          : ts("pinning.status.failed");
  const tone =
    state === "pinned"
      ? "status-green"
      : state === "degraded"
        ? "status-amber"
        : state === "failed"
          ? "status-red"
          : "status-not-started";
  const degradation = degradationLabel(pinning, ts, tp);
  const waiver = pinning.waiver;
  const expired = Boolean(waiver?.expiresAt && Date.parse(waiver.expiresAt) < (now ?? Date.now()));
  return (
    <div className="flex flex-wrap items-center gap-1 my-1" data-testid="pinning-status-badge">
      <span className={`status-chip ${tone}`}>{label}</span>
      {degradation && (
        <span
          className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
          data-testid="pinning-degradation-label"
        >
          {renderMarkers(degradation, tp)}
        </span>
      )}
      {(waiver || pinning.waived) && (
        <span
          className={`status-chip ${expired ? "status-not-started" : "status-info"}`}
          data-testid="pinning-waiver-chip"
        >
          {expired ? ts("pinning.waiverExpired") : ts("pinning.status.waived")}
        </span>
      )}
    </div>
  );
}

function primaryOf(matrix: SizingMatrix, pinning: SourcePinningPayload | null): PrimarySourcePayload | null {
  if (matrix.primarySource) return matrix.primarySource;
  const sel = pinning?.selected;
  if (!sel) return null;
  // Only the minimal display shape is available from selected; represent it
  // as a partial primary when the full primarySource field is absent.
  return {
    label: sel.label,
    url: sel.url ?? null,
    origin: sel.origin,
    raw: { sizeB: NaN, year: NaN },
    toAnchor2026: { anchorTotal: matrix.anchor?.total ?? NaN, method: "same_year", factor: 1 },
    rankKeys: {
      recordedReference: 0,
      consensusTier: 0,
      periodDistance: 0,
      definitionFit: 0,
      publicationTier: 0,
      identityOrder: 0,
    },
  };
}

export function PinningSummaryCard({ matrix, now }: { matrix: SizingMatrix; now?: number }) {
  const ts = useTranslations("market.sizing");
  const tp = useTranslations();
  const pinning = matrix.sourcePinning ?? null;
  const primary = primaryOf(matrix, pinning);
  if (!pinning && !primary) {
    return (
      <p
        className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] my-1"
        data-testid="pinning-legacy-note"
      >
        {ts("pinning.noSourcePinning")}
      </p>
    );
  }
  const coherence = pinning?.coherence;
  const status = coherence?.status ?? "not_applicable";
  const gateTone = status === "pass" ? "status-green" : status === "fail" ? "status-red" : "status-not-started";
  const gateLabel =
    status === "pass"
      ? ts("pinning.coherence.pass")
      : status === "fail"
        ? ts("pinning.coherence.fail")
        : coherence?.basis === "cagr_only"
          ? ts("pinning.coherence.cagrOnly")
          : ts("pinning.coherence.notApplicable");
  const band = coherence?.levelBand;
  const regionAxis = pinning?.regionAxis;
  const axisSource = regionAxis?.source;
  const axisSourceLabel =
    axisSource === "primary"
      ? ts("pinning.regionAxisSource.primary")
      : axisSource === "fallback"
        ? ts("pinning.regionAxisSource.fallback")
        : axisSource === "domestic_kr"
          ? ts("pinning.regionAxisSource.domesticKr")
          : axisSource === "legacy_default"
            ? ts("pinning.regionAxisSource.legacyDefault")
            : null;
  const raw = primary?.raw;
  const anchorTotal = primary?.toAnchor2026?.anchorTotal ?? matrix.anchor?.total;
  return (
    <div className="sizing-grade-card mt-3" data-testid="pinning-summary-card">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <strong className="text-[length:var(--fs-caption)]">{ts("pinning.primarySource")}</strong>
        <PinningStatusBadge pinning={pinning} now={now} />
      </div>
      {primary && (
        <p className="mb-1 text-[length:var(--fs-caption)]" data-testid="primary-source-block">
          <strong data-i18n-exempt="user-data">{primary.label}</strong>
          {primary.url ? (
            <>
              {" "}
              ·{" "}
              <a href={primary.url} target="_blank" rel="noreferrer" className="text-[color:var(--accent)] underline">
                {primary.url}
              </a>
            </>
          ) : null}
          {raw && Number.isFinite(raw.sizeB) ? (
            <>
              {" "}
              · {ts("pinning.originalSize")} ${raw.sizeB}B @{raw.year}
              {typeof raw.cagr === "number" ? ` · ${ts("pinning.originalCagr")} ${pct(raw.cagr)}` : ""}
            </>
          ) : null}
          {Number.isFinite(anchorTotal) ? (
            <>
              {" "}
              · {ts("pinning.anchor2026")} ${num(anchorTotal)}B
            </>
          ) : null}
          {primary.toAnchor2026 ? (
            <>
              {" "}
              · {ts("pinning.projectionMethod")}{" "}
              {primary.toAnchor2026.method === "same_year"
                ? ts("pinning.sameYear")
                : `${ts("pinning.projected")}${primary.toAnchor2026.backCast ? ` (${ts("pinning.backCast")})` : ""}`}
            </>
          ) : null}
        </p>
      )}
      {coherence && (
        <div className="text-[length:var(--fs-caption)]" data-testid="coherence-gate-block">
          <p className="mb-1">
            <strong>{ts("pinning.coherenceLabel")}</strong>{" "}
            <span className={`status-chip ${gateTone}`} data-testid="coherence-gate-status">
              {gateLabel}
            </span>
            {typeof coherence.gComp === "number" && (
              <>
                {" "}
                · {ts("pinning.compositionCagr")} {pct(coherence.gComp)}
              </>
            )}
            {typeof coherence.primaryCagr === "number" && (
              <>
                {" "}
                · {ts("pinning.primaryCagr")} {pct(coherence.primaryCagr)}
              </>
            )}
            {typeof coherence.gImplied === "number" && (
              <>
                {" "}
                · {ts("pinning.impliedCagr")} {pct(coherence.gImplied)}
              </>
            )}
            {typeof coherence.checkYear === "number" && (
              <>
                {" "}
                · {ts("pinning.gateYear")} {coherence.checkYear}
              </>
            )}
          </p>
          {band && typeof band.lowerPct === "number" && typeof band.upperPct === "number" && (
            <p className="mb-1 text-[color:var(--muted-fg)]" data-testid="level-band-line">
              <strong>{ts("pinning.levelBand")}:</strong>{" "}
              {ts("pinning.levelBandText", {
                lower: (band.lowerPct * 100).toFixed(1),
                upper: (band.upperPct * 100).toFixed(1),
              })}
            </p>
          )}
          {status === "not_applicable" && coherence.reason && (
            <p className="mb-1 text-[color:var(--muted-fg)]">
              {ts("pinning.notApplicableReason")}: {renderMarkers(coherence.reason, tp)}
            </p>
          )}
        </div>
      )}
      {pinning?.segmentSource?.label && (
        <p className="mb-1 text-[length:var(--fs-caption)]" data-testid="segment-source-line">
          {ts("pinning.segmentSource")}: <strong data-i18n-exempt="user-data">{pinning.segmentSource.label}</strong>
          {pinning.segmentAxis?.source === "fallback" || pinning.segmentSource.label !== primary?.label ? (
            <span className="ml-1">{ts("pinning.segmentFallbackUsed")}</span>
          ) : null}
        </p>
      )}
      {regionAxis && (
        <p className="mb-1 text-[length:var(--fs-caption)]" data-testid="region-axis-line">
          {ts("pinning.regionAxis")}: {axisSourceLabel}
          {regionAxis.sourceLabel ? (
            <>
              {" ("}
              <span data-i18n-exempt="user-data">{regionAxis.sourceLabel}</span>
              {")"}
            </>
          ) : (
            ""
          )}
        </p>
      )}
    </div>
  );
}

export function GrowthGapSplit({ matrix }: { matrix: SizingMatrix }) {
  const ts = useTranslations("market.sizing");
  const ext = matrix.externalForecast;
  if (!ext) return null;
  const warnings: ConsistencyWarning[] = matrix.consistency?.warnings ?? [];
  const horizonMismatch = warnings.some((w) => w.code === "horizon_mismatch");
  const hasGrowthGap = typeof ext.cagrGapPct === "number";
  const hasSizeGap = typeof ext.gapPct === "number";
  if (horizonMismatch && !hasGrowthGap) {
    return (
      <p
        className="mb-1 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
        data-testid="horizon-mismatch-line"
      >
        {ts("growth.horizonMismatch")}
      </p>
    );
  }
  if (!hasGrowthGap && !hasSizeGap) return null;
  return (
    <div className="flex flex-col gap-1" data-testid="growth-gap-split">
      {hasGrowthGap && (
        <p className="m-0 text-[length:var(--fs-caption)]" data-testid="growth-gap-line">
          <strong>{ts("growth.growthGap")}:</strong>{" "}
          {ts("growth.growthGapText", {
            gap: `${(ext.cagrGapPct as number) > 0 ? "+" : ""}${(ext.cagrGapPct as number).toFixed(1)}`,
          })}
        </p>
      )}
      {hasSizeGap && (
        <p
          className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
          data-testid="base-mismatch-line"
        >
          <strong>{ts("growth.baseMismatch")}:</strong>{" "}
          {ts("growth.baseMismatchText", {
            difference: `${(ext.gapPct as number) > 0 ? "+" : ""}${(ext.gapPct as number).toFixed(1)}`,
          })}
        </p>
      )}
    </div>
  );
}

/** Step-5 amber warning for forecast extraction items rejected by the
 *  source-identity / coherence gates (design 2026-12-15-s1-search-source-acquisition
 *  D-14/§8). States the rejection plainly — the version has no external
 *  forecast gap rather than a fabricated/zero gap. */
export function ForecastConsistencyWarning({ warnings }: { warnings?: readonly ConsistencyWarning[] }) {
  const ts = useTranslations("market.sizing");
  const tp = useTranslations();
  const relevant = (warnings ?? []).filter(
    (w) => w.code === "forecast_incoherent" || w.code === "forecast_source_mismatch",
  );
  if (relevant.length === 0) return null;
  return (
    <div
      className="sizing-grade-card mt-2"
      role="note"
      data-testid="forecast-consistency-warning"
      style={{ overflowWrap: "anywhere" }}
    >
      {relevant.map((w, i) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: warning list is static per render
          key={`${w.code}-${i}`}
          className="m-0 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
          data-testid={`forecast-warning-${w.code}`}
          title={renderProsePlain(w.detail, proseT(tp), tp)}
        >
          <span className="status-chip status-amber mr-1">{ts("sectionScope.warningLabel")}</span>
          <strong>
            {w.code === "forecast_incoherent" ? ts("growth.forecastIncoherent") : ts("growth.forecastSourceMismatch")}
          </strong>
          <span className="block text-[color:var(--muted-fg)]">
            {w.code === "forecast_incoherent"
              ? ts("growth.forecastIncoherentBody")
              : ts("growth.forecastSourceMismatchBody")}
          </span>
          {w.detail && (
            <details className="mt-0.5">
              <summary className="cursor-pointer text-[color:var(--accent)]">
                {ts("growth.forecastWarningDetails")}
              </summary>
              <span className="block text-[color:var(--muted-fg)]">{renderProseMarkers(w.detail, proseT(tp), tp)}</span>
            </details>
          )}
        </p>
      ))}
    </div>
  );
}

export function SectionScopeBadge({
  scope,
  section,
  warnings,
}: {
  scope?: "domestic" | "global" | "overseas" | null;
  section: string;
  warnings?: readonly ConsistencyWarning[];
}) {
  const ts = useTranslations("market.sizing");
  const tp = useTranslations();
  const relevant = (warnings ?? []).filter((w) => w.section === section || !w.section);
  const normalizedScope = scope === "overseas" ? "global" : scope;
  const label =
    normalizedScope === "domestic"
      ? ts("scope.sectionBadge.domestic")
      : normalizedScope === "global"
        ? ts("scope.sectionBadge.global")
        : ts("scope.sectionBadge.unrecorded");
  const tone =
    normalizedScope === "domestic"
      ? "status-info"
      : normalizedScope === "global"
        ? "status-green"
        : "status-not-started";
  const codeLabel = (code: string): string => {
    if (code === "korea_presence_unverified") return ts("sectionScope.warning.koreaPresenceUnverified");
    if (code === "global_competitor_unverified") return ts("sectionScope.warning.globalCompetitorUnverified");
    if (code === "scope_unrecorded_competitive") return ts("sectionScope.warning.scopeUnrecordedCompetitive");
    if (code === "regulatory_global_note_out_of_scope")
      return ts("sectionScope.warning.regulatoryGlobalNoteOutOfScope");
    if (code === "cagr_range_sourced") return ts("sectionScope.warning.cagrRangeSourced");
    if (code === "horizon_mismatch") return ts("sectionScope.warning.horizonMismatch");
    if (code === "forecast_incoherent") return ts("sectionScope.warning.forecastIncoherent");
    if (code === "forecast_source_mismatch") return ts("sectionScope.warning.forecastSourceMismatch");
    return code;
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid={`section-scope-${section}`}>
      <span className={`status-chip ${tone}`}>{label}</span>
      {relevant.map((w, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: warning list is static per render
          key={`${w.code}-${i}`}
          className="status-chip status-amber"
          title={renderProsePlain(w.detail, proseT(tp), tp)}
          data-testid={`section-scope-warning-${w.code}`}
        >
          {ts("sectionScope.warningLabel")}: {codeLabel(w.code)}
        </span>
      ))}
    </span>
  );
}

export { WaiverPanel, CorrectionUnpinControls } from "./PinningActions.tsx";
