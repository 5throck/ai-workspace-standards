"use client";

// TargetScopeEditor - ADR-0179 slice 1: the person-set structured target
// scope on the S2 opportunity detail. Step 2 (대상 범위) of the consolidated
// 진입시장 산정 card, PROPS-FED: the parent owns ALL loading and passes the
// scope + linked-S1 reference in. It only edits and saves through the SAME
// human-only PUT.
//
// Design 2026-12-14-s1-single-source-pinning §6.6 (a)/(c), D-P11/D-P13:
// the linked S1 adopted region axis is the canonical S2 region vocabulary;
// country options come only from stored country rows of the linked version
// (GET target-scope returns country_options) and only backed/mapped countries
// are offered. Honest degradation: when there are no country rows, no empty
// country picker is rendered and region-only behavior is unchanged.
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../lib/api.ts";
import {
  SCOPE_UNIT_BASIS_CAPTION,
  TARGET_SCOPE_REGIONS,
  TARGET_SCOPE_UNIT_BASIS_LABEL,
  resolveUnitBasis,
  type TargetScope,
} from "../lib/target-scope.ts";
import { getRegionTaxonomyEntry } from "../lib/region-taxonomy.ts";
import type { extractSizingVersionScope } from "../lib/anchor-scope.ts";
import { checkSegmentReferences } from "../lib/market-sizing.ts";
import { useLocale, useTranslations } from "next-intl";
import { pickLocalizedValue } from "../i18n/config.ts";
import { formatNumber } from "../lib/format.ts";
import { renderMarkers } from "../lib/markers.ts";

/** Reference row of the LINKED S1 analysis/version. */
export interface LinkedSizingReference {
  analysis_id: string;
  version_id: string;
  version_no: number;
  scope: ReturnType<typeof extractSizingVersionScope>;
  anchor_value_krw_m: number | null;
  confidence_grade: string | null;
  href: string;
}

export interface TargetScopeCountryOption {
  iso_code: string;
  label: string;
  label_ko: string;
  s1_region_code: string;
  has_size: boolean;
  has_cagr: boolean;
  has_share: boolean;
  size: {
    value: number;
    unit: { code: string; currency: string | null; scale: number };
    year: number;
    value_status: "stated" | "derived";
    provenance?: { source_label?: string } | null;
  } | null;
  cagr: {
    value: number;
    unit: { code: string; currency: string | null; scale: number };
    year: number;
    value_status: "stated" | "derived";
    provenance?: { source_label?: string } | null;
  } | null;
}

function regionLabelOf(code: string, ts: (key: string) => string, locale: string): string {
  const registry = getRegionTaxonomyEntry(code);
  if (registry) return pickLocalizedValue(locale, registry.labels) ?? registry.labels.ko;
  switch (code) {
    case "kr":
      return ts("region.kr");
    case "we":
      return ts("region.we");
    case "ee":
      return ts("region.ee");
    case "ru":
      return ts("region.ru");
    case "na":
      return ts("region.na");
    case "cn":
      return ts("region.cn");
    case "sea":
      return ts("region.sea");
    case "sa":
      return ts("region.sa");
    case "af":
      return ts("region.af");
    case "me":
      return ts("region.me");
    case "worldwide":
      return ts("region.worldwide");
    default:
      return code;
  }
}

function scopeErrorKey(code: string): string | null {
  switch (code) {
    case "country_not_in_region":
      return "errors.countryNotInRegion";
    case "country_unmapped":
      return "errors.countryUnmapped";
    case "region_country_namespace_collision":
      return "errors.regionCountryNamespaceCollision";
    case "invalid_country_code":
      return "errors.invalidCountryCode";
    case "country_not_backed_by_sizing_data":
      return "errors.countryNotBackedBySizingData";
    case "scope_required":
      return "errors.scopeRequired";
    case "invalid_request":
      return "errors.invalidRequest";
    default:
      return null;
  }
}

export function TargetScopeEditor({
  opportunityId,
  canAct,
  linked,
  scope,
  matrixRegions,
  matrixSegments,
  lastValidVersionNo,
  disabledReason,
  onSaved,
  onOpenSegmentRemap,
}: {
  opportunityId: string;
  canAct: boolean;
  linked: LinkedSizingReference | null;
  scope: TargetScope | null;
  matrixRegions: Array<{ code: string; label: string; weight: number }>;
  matrixSegments: Array<{ code: string; label: string }>;
  lastValidVersionNo?: number | null;
  disabledReason: string | null;
  onSaved: (saved: TargetScope) => void | Promise<void>;
  onOpenSegmentRemap?: (() => void) | null;
}) {
  const t = useTranslations("components.targetScope.editor");
  const ts = useTranslations("market.sizing");
  const tc = useTranslations("common");
  const tr = useTranslations();
  const locale = useLocale();
  const [regions, setRegions] = useState<string[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [segments, setSegments] = useState("");
  const [unitBasis, setUnitBasis] = useState<ReturnType<typeof resolveUnitBasis>>("krw_m_year");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [countryOptions, setCountryOptions] = useState<TargetScopeCountryOption[]>([]);
  const [marketGeography, setMarketGeography] = useState<"domestic" | "global" | null>(null);

  // Country options + linked market geography are read-only; fetched from the
  // target-scope GET (additive fields) so the parent remains unchanged.
  useEffect(() => {
    let cancelled = false;
    api
      .get<{
        country_options?: TargetScopeCountryOption[];
        market_geography?: "domestic" | "global" | null;
      }>(`/api/opportunities/${encodeURIComponent(opportunityId)}/target-scope`)
      .then((r) => {
        if (cancelled) return;
        setCountryOptions(r.data.country_options ?? []);
        setMarketGeography(r.data.market_geography ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [opportunityId]);

  const applyScope = useCallback((s: TargetScope | null, l: LinkedSizingReference | null) => {
    setRegions(s?.regions ?? []);
    setCountries(s?.countries ?? []);
    setSegments((s?.segments ?? []).join(", "));
    setUnitBasis(resolveUnitBasis(s?.unit_basis, l?.scope?.unit_basis ?? null));
  }, []);

  useEffect(() => {
    applyScope(scope, linked);
  }, [scope, linked, applyScope]);

  function toggleRegion(r: string) {
    if (r === "worldwide") {
      setRegions((cur) => (cur.includes("worldwide") ? [] : ["worldwide"]));
      setCountries([]);
      return;
    }
    setRegions((cur) => {
      const next = cur.includes("worldwide") ? [r] : cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r];
      return next;
    });
  }

  function toggleCountry(iso: string) {
    setCountries((cur) => {
      const next = cur.includes(iso) ? cur.filter((x) => x !== iso) : [...cur, iso];
      return next;
    });
    setRegions((cur) => (cur.includes("worldwide") ? [] : cur));
  }

  async function save() {
    if (regions.length === 0 && countries.length === 0) {
      setError(ts("errors.scopeRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = {
        regions,
        countries,
        segments: segments
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const r = await api.put<{ scope: TargetScope }>(
        `/api/opportunities/${encodeURIComponent(opportunityId)}/target-scope`,
        body,
      );
      await onSaved(r.data.scope);
      setNotice(t("targetScopeSaved"));
    } catch (err) {
      if (err instanceof ApiError) {
        const key = scopeErrorKey(err.code);
        setError(key ? ts(key) : err.message);
      } else {
        setError(err instanceof Error ? err.message : tc("saveFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  if (!canAct && !scope && !disabledReason) return null;

  const domestic = marketGeography === "domestic";
  const regionChoices =
    matrixRegions.length > 0
      ? [
          ...matrixRegions.map((r) => ({
            code: r.code,
            label: t("p1S1WeightP2", { label: r.label, weight: r.weight }),
          })),
          ...regions
            .filter((c) => !matrixRegions.some((r) => r.code === c))
            .map((c) => ({ code: c, label: t("p1PreviouslySavedCode", { code: c }) })),
        ]
      : domestic
        ? [{ code: "KR", label: regionLabelOf("KR", ts, locale) }]
        : TARGET_SCOPE_REGIONS.map((r) => ({ code: r, label: regionLabelOf(r, ts, locale) }));

  return (
    <section aria-label={t("targetScope")} className="market-section" data-testid="target-scope-editor">
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">{t("theMarketScopeThisDeal")}</p>
      {marketGeography === "domestic" && (
        <p
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
          data-testid="target-scope-domestic-note"
        >
          {ts("scope.scopeNotice")}
        </p>
      )}
      {linked && marketGeography == null && (
        <p
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
          data-testid="target-scope-legacy-scope"
        >
          {ts("scope.legacyDefaultGlobal")}
        </p>
      )}
      {disabledReason && (
        <p
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
          data-testid="target-scope-disabled"
        >
          {renderMarkers(disabledReason, tr)}
        </p>
      )}
      {scope && (
        <p className="text-[length:var(--fs-caption)] mb-2" data-testid="target-scope-current">
          {t("currentRegion")} {scope.regions.map((r) => regionLabelOf(r, ts, locale)).join(" / ")}
          {(scope.countries ?? []).length > 0
            ? ` · ${ts("countryData.countryTags")} ${(scope.countries ?? []).join(", ")}`
            : ""}
          {t("segmentsP1", { segments: scope.segments.length > 0 ? scope.segments.join(", ") : "—" })}
          {" · "}
          {(TARGET_SCOPE_UNIT_BASIS_LABEL as Record<string, string>)[scope.unit_basis] ?? scope.unit_basis}
          <span className="text-[color:var(--muted-fg)]">
            {" "}
            ({scope.set_by} · {scope.set_at.slice(0, 10)})
          </span>
        </p>
      )}
      {!scope && (
        <p
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
          data-testid="target-scope-empty"
        >
          {t("notSetFollowsTheDefault")}
        </p>
      )}
      {linked ? (
        <div className="text-[length:var(--fs-caption)] mb-2" data-testid="target-scope-linked-sizing">
          <span className="status-chip status-info">{t("linkedS1MarketSizingAnalysis")}</span>{" "}
          <a href={linked.href} className="underline">
            {t("openOnTheS1Screen")}
          </a>
          {" · "}v{linked.version_no}
          {linked.scope
            ? t("evidenceScopeP1", {
                scope: `${linked.scope.regions.map((r) => regionLabelOf(r, ts, locale)).join(" / ")}${linked.scope.segments.length > 0 ? t("segmentsP12", { segments: linked.scope.segments.join(", ") }) : ""}${linked.scope.unit_basis ? t("unitP1", { unit: linked.scope.unit_basis }) : ""}`,
              })
            : t("evidenceScopeNotFilledScoped")}
          <span className="text-[color:var(--muted-fg)]" data-testid="target-scope-unit-basis">
            {" · "}
            {t("unitBasis")}{" "}
            {unitBasis
              ? ((TARGET_SCOPE_UNIT_BASIS_LABEL as Record<string, string>)[unitBasis] ?? unitBasis)
              : t("undeclaredCannotEstimateInKrw")}{" "}
            ({SCOPE_UNIT_BASIS_CAPTION})
          </span>
          {linked.anchor_value_krw_m != null &&
            t("anchorValueP1KrwM", { value: formatNumber(linked.anchor_value_krw_m, locale) })}
          {linked.confidence_grade && t("confidenceP1", { grade: linked.confidence_grade })}
        </div>
      ) : (
        !disabledReason && (
          <p
            className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
            data-testid="target-scope-linked-empty"
          >
            {t("noLinkedS1MarketSizing")}
          </p>
        )
      )}
      {(() => {
        const selected = segments
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const axis =
          matrixSegments.length > 0
            ? matrixSegments
            : (linked?.scope?.segments ?? []).map((code) => ({ code, label: code }));
        const stale = checkSegmentReferences(selected, axis);
        if (stale.length === 0) return null;
        const fromEarlier =
          lastValidVersionNo != null
            ? t("segmentNotInPinnedVersionFromEarlier", {
                version: linked?.version_no != null ? `v${linked.version_no}` : "—",
                segments: stale.map((v) => v.code).join(", "),
                lastValidVersion: `v${lastValidVersionNo}`,
              })
            : null;
        return (
          <p
            role="status"
            className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg)] mb-2"
            data-testid="target-scope-segment-stale"
          >
            {fromEarlier ??
              t("segmentNotInPinnedVersion", {
                version: linked?.version_no != null ? `v${linked.version_no}` : "—",
                segments: stale.map((v) => v.code).join(", "),
              })}
          </p>
        );
      })()}
      {onOpenSegmentRemap && canAct && (
        <button
          type="button"
          className="btn-ghost btn-sm mb-2"
          onClick={onOpenSegmentRemap}
          data-testid="target-scope-open-remap"
        >
          {t("remapAction")}
        </button>
      )}
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-1">
          {renderMarkers(error, tr)}
        </p>
      )}
      {notice && (
        <p role="status" className="text-[color:var(--green-fg)] text-[length:var(--fs-caption)] mb-1">
          {renderMarkers(notice, tr)}
        </p>
      )}
      {canAct && (
        <div>
          <div className="grid md:grid-cols-2 gap-3 mb-2">
            <fieldset
              className="border border-[color:var(--border)] rounded p-2 min-w-0"
              disabled={disabledReason != null}
              data-testid="target-scope-region-group"
            >
              <legend className="text-[length:var(--fs-caption)] font-semibold px-1">{t("region")}</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {regionChoices.map((r) => (
                  <label key={r.code} className="flex items-center gap-1 text-[length:var(--fs-caption)]">
                    <input
                      type="checkbox"
                      disabled={disabledReason != null}
                      checked={regions.includes(r.code)}
                      onChange={() => toggleRegion(r.code)}
                    />{" "}
                    {r.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset
              className="border border-[color:var(--border)] rounded p-2 min-w-0"
              disabled={disabledReason != null}
              data-testid="target-scope-segment-group"
            >
              <legend className="text-[length:var(--fs-caption)] font-semibold px-1">{t("segment")}</legend>
              {matrixSegments.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 mb-1">
                  {matrixSegments.map((s) => (
                    <label key={s.code} className="flex items-center gap-1 text-[length:var(--fs-caption)]">
                      <input
                        type="checkbox"
                        disabled={disabledReason != null}
                        checked={segments
                          .split(",")
                          .map((x) => x.trim())
                          .filter(Boolean)
                          .includes(s.code)}
                        onChange={() => {
                          const cur = segments
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean);
                          const next = cur.includes(s.code) ? cur.filter((x) => x !== s.code) : [...cur, s.code];
                          setSegments(next.join(", "));
                        }}
                      />{" "}
                      {s.label}
                    </label>
                  ))}
                </div>
              )}
              <input
                aria-label={t("enterSegmentDirectly")}
                placeholder={t("enterDirectlyCommaSeparated")}
                value={segments}
                onChange={(e) => setSegments(e.target.value)}
                disabled={disabledReason != null}
                className="sizing-new-input sizing-new-input-sm w-full"
              />
            </fieldset>
          </div>
          {countryOptions.length > 0 && (
            <fieldset
              className="border border-[color:var(--border)] rounded p-2 min-w-0 mb-2"
              disabled={disabledReason != null}
              data-testid="target-scope-country-group"
            >
              <legend className="text-[length:var(--fs-caption)] font-semibold px-1">
                {ts("countryData.selectLabel")}
              </legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {countryOptions.map((opt) => {
                  const name = pickLocalizedValue(locale, { ko: opt.label_ko, en: opt.label }) ?? opt.label;
                  const valueSummary = [
                    opt.size
                      ? `${ts("countryData.size")} ${opt.size.value}${opt.size.unit?.code ? ` ${opt.size.unit.code}` : ""} (${opt.size.year}, ${opt.size.value_status === "derived" ? ts("countryData.derived") : ts("countryData.stated")})`
                      : ts("countryData.sizeMissing"),
                    opt.cagr
                      ? `${ts("countryData.cagr")} ${opt.cagr.value}${opt.cagr.unit?.code ? ` ${opt.cagr.unit.code}` : ""} (${opt.cagr.value_status === "derived" ? ts("countryData.derived") : ts("countryData.stated")})`
                      : ts("countryData.cagrMissing"),
                  ].join(" · ");
                  return (
                    <label
                      key={opt.iso_code}
                      className="flex items-start gap-1 text-[length:var(--fs-caption)]"
                      title={valueSummary}
                    >
                      <input
                        type="checkbox"
                        disabled={disabledReason != null}
                        checked={countries.includes(opt.iso_code)}
                        onChange={() => toggleCountry(opt.iso_code)}
                      />{" "}
                      <span>
                        {ts("countryData.optionLabel", { name: name, code: opt.iso_code })}
                        <span className="block text-[color:var(--muted-fg)]">{valueSummary}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={busy || (regions.length === 0 && countries.length === 0) || disabledReason != null}
            onClick={() => void save()}
          >
            {tc("save")}
          </button>
        </div>
      )}
    </section>
  );
}
