"use client";

// S1 external-grounding gate notice (design 2026-12-15-s1-data-source-required-gate-design
// D-10, DEC-20261215-06) extended by the search/source acquisition design (D-9/D-12):
// Two modes:
//  - "empty": zero grounded versions (status=data_source_required) — replaces the
//    report entirely so no fabricated/incomplete matrix is rendered.
//  - "retained": a grounded prior version remains while the latest attempt needs
//    data — banner above the still-valid report.
// Diagnostics (collapsible, both modes/read) + write-only assisted search (URL
// submission, keyword re-search, candidate extraction, form prefill). Nothing is
// auto-saved or auto-rerun: recording stays the existing PUT external-reference
// and re-analysis stays the existing shared rerun path.
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { api, ApiError } from "../../../lib/api.ts";
import type { SearchDiagnosticsView } from "../../../lib/s1-search-diagnostics.ts";
import { SearchDiagnosticsPanel } from "./SearchDiagnosticsPanel.tsx";
import { SearchAssistSection } from "./SearchAssistSection.tsx";
import { useSearchAssist } from "./useSearchAssist.ts";
import type { SearchAssistReferencePrefill } from "./types.ts";
import { ReferenceFormFields } from "./ReferenceFormFields.tsx";
import {
  applyReferenceToEmptyFields,
  type ExternalReferenceViewLike,
  formFromReference,
  makeEmptyRefForm,
  type RefForm,
  refFormSnapshot,
  valueToText,
} from "./externalReferenceForm.ts";

export type { ExternalReferenceViewLike, RefForm, RefGeography } from "./externalReferenceForm.ts";
export {
  applyReferenceToEmptyFields,
  formFromReference,
  makeEmptyRefForm,
  refFormSnapshot,
} from "./externalReferenceForm.ts";

export function DataSourceRequiredNotice({
  analysisId,
  industryId,
  status,
  hasGroundedVersions,
  latestGroundedVersionNo,
  geography,
  mode,
  onRerun,
  canCurate = true,
  searchDiagnostics = null,
}: {
  analysisId: string;
  industryId: string;
  status: string;
  hasGroundedVersions: boolean;
  latestGroundedVersionNo: number | null;
  geography?: "domestic" | "global" | null;
  mode: "empty" | "retained";
  onRerun?: (opts?: { extraQueries?: string[] }) => void;
  /** Optional actor capability gate; MarketReport passes the authenticated role. */
  canCurate?: boolean;
  /** GET analyses/[id].search_diagnostics (latest data_source_required failure); nullable. */
  searchDiagnostics?: SearchDiagnosticsView | null;
}) {
  const t = useTranslations("stages.s1.dataSourceRequired");
  const ta = useTranslations("stages.s1.searchAssist");
  const tcPanel = useTranslations("stages.s1.calibrationPanel");
  const ts = useTranslations("market.sizing");
  const [refForm, setRefForm] = useState<RefForm>(() => makeEmptyRefForm(geography));
  const refFormRef = useRef(refForm);
  refFormRef.current = refForm;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [prefillApplied, setPrefillApplied] = useState(false);
  const [activeReference, setActiveReference] = useState<ExternalReferenceViewLike | null>(null);
  const [recordedSnapshot, setRecordedSnapshot] = useState(() => refFormSnapshot(makeEmptyRefForm(geography)));
  const [referenceRevision, setReferenceRevision] = useState(0);
  const [rerunBlocked, setRerunBlocked] = useState(false);
  const touchedRef = useRef<Partial<Record<keyof RefForm, boolean>>>({});

  function updateField<K extends keyof RefForm>(key: K, value: RefForm[K]) {
    touchedRef.current[key] = true;
    setRerunBlocked(false);
    const next: RefForm = { ...refFormRef.current, [key]: value };
    refFormRef.current = next;
    setRefForm(next);
  }

  function applyPrefill(prefill: SearchAssistReferencePrefill) {
    const next: RefForm = { ...refFormRef.current };
    let changed = false;
    const fill = (key: Exclude<keyof RefForm, "market_geography">, value: string | number | undefined | null) => {
      const text = valueToText(value);
      if (text === null) return;
      const untouchedDefaultTargetYear =
        key === "target_year" && !touchedRef.current.target_year && next.target_year.trim() === "2030";
      // never overwrite a user-entered value
      if (next[key].trim() !== "" && !untouchedDefaultTargetYear) return;
      if (next[key] === text) return;
      next[key] = text;
      changed = true;
    };
    fill("source_label", prefill.source_label);
    fill("source_url", prefill.source_url);
    if (
      (prefill.market_geography === "domestic" || prefill.market_geography === "global") &&
      next.market_geography === ""
    ) {
      next.market_geography = prefill.market_geography;
      changed = true;
    }
    fill("base_year", prefill.base_year);
    fill("base_size_b", prefill.base_size_b);
    fill("target_year", prefill.target_year);
    fill("external_cagr_pct", prefill.external_cagr_pct);
    if (changed) {
      refFormRef.current = next;
      setRefForm(next);
      setPrefillApplied(true);
      setRerunBlocked(false);
    }
  }

  const assist = useSearchAssist(analysisId, applyPrefill);

  // Show the currently registered reference after a failed rerun / fresh mount.
  // Fetches the existing GET contract; never writes or overwrites user-typed fields.
  // biome-ignore lint/correctness/useExhaustiveDependencies: saved/referenceRevision intentionally re-trigger the GET after a save
  useEffect(() => {
    if (!canCurate) return;
    let cancelled = false;
    api
      .get<{ reference: ExternalReferenceViewLike | null }>(
        `/api/market-overview/industry/${encodeURIComponent(industryId)}/external-reference`,
      )
      .then((res) => {
        if (cancelled) return;
        const ref = res.data?.reference ?? null;
        setActiveReference(ref);
        if (!ref) return;
        const applied = applyReferenceToEmptyFields(refFormRef.current, ref, {
          targetYearTouched: Boolean(touchedRef.current.target_year),
        });
        if (applied.changed) {
          refFormRef.current = applied.form;
          setRefForm(applied.form);
        }
        setRecordedSnapshot(refFormSnapshot(formFromReference(ref)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [industryId, canCurate, saved, referenceRevision]);

  async function saveReference() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    setRerunBlocked(false);
    const formToSave = refFormRef.current;
    try {
      const res = (await api.put(`/api/market-overview/industry/${encodeURIComponent(industryId)}/external-reference`, {
        source_label: formToSave.source_label,
        source_url: formToSave.source_url || null,
        target_year: Number(formToSave.target_year),
        external_cagr_pct: formToSave.external_cagr_pct ? Number(formToSave.external_cagr_pct) : undefined,
        external_size_b: formToSave.external_size_b ? Number(formToSave.external_size_b) : null,
        market_geography: formToSave.market_geography || undefined,
        base_year: formToSave.base_year ? Number(formToSave.base_year) : undefined,
        base_size_b: formToSave.base_size_b ? Number(formToSave.base_size_b) : undefined,
      })) as { data?: { reference?: ExternalReferenceViewLike } };
      if (res.data?.reference) setActiveReference(res.data.reference);
      setSaved(true);
      setPrefillApplied(false);
      setRecordedSnapshot(refFormSnapshot(formToSave));
      setReferenceRevision((n) => n + 1);
    } catch (err) {
      if (err instanceof ApiError && err.code === "reference_incoherent") {
        setError(ts("errors.referenceIncoherent"));
      } else if (
        err instanceof ApiError &&
        (err.code === "market_geography_required" || err.code === "invalid_market_geography")
      ) {
        setError(ts("errors.marketGeographyRequired"));
      } else {
        setError(err instanceof Error ? err.message : tcPanel("failedToRecordTheExternal"));
      }
    } finally {
      setBusy(false);
    }
  }

  function handleRerun(opts?: { extraQueries?: string[] }) {
    if (!onRerun) return;
    if (refFormSnapshot(refFormRef.current) !== recordedSnapshot) {
      setRerunBlocked(true);
      return;
    }
    setRerunBlocked(false);
    onRerun(opts);
  }

  const canSubmitReference =
    !busy &&
    refForm.source_label.trim() !== "" &&
    refForm.market_geography !== "" &&
    refForm.target_year.trim() !== "" &&
    (refForm.external_cagr_pct.trim() !== "" ||
      refForm.base_size_b.trim() !== "" ||
      refForm.external_size_b.trim() !== "");

  const retainedVersion = latestGroundedVersionNo ?? "";

  return (
    <section
      aria-label={t("title")}
      className="market-section sizing-step"
      data-testid="data-source-required-notice"
      data-mode={mode}
      data-status={status}
      data-has-grounded-versions={hasGroundedVersions ? "true" : "false"}
      data-geography={geography ?? ""}
      data-analysis-id={analysisId}
    >
      <div role="status" aria-live="polite">
        {mode === "retained" ? (
          <h2 className="text-[length:var(--fs-body)] m-0 mb-1">{t("retainedBanner", { version: retainedVersion })}</h2>
        ) : (
          <h2 className="text-[length:var(--fs-body)] m-0 mb-1">{t("title")}</h2>
        )}
        <p className="mt-0 mb-1 text-[length:var(--fs-caption)]">{t("body")}</p>
        <p className="mt-0 mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("noVersionBumped")}</p>
      </div>

      {/* Read surface: diagnostics collapsible panel (native details/summary) — visible in both modes and to viewers. */}
      <details className="mb-2" data-testid="search-diagnostics-details">
        <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">
          {t("diagnosticsToggle")}
        </summary>
        <div className="mt-2">
          <SearchDiagnosticsPanel
            diagnostics={searchDiagnostics ?? null}
            onExtractUrl={canCurate ? (url) => void assist.runSearchAssist({ mode: "url", url }, url) : undefined}
            extractingUrl={assist.extractingUrl}
            assistBusy={assist.assistBusy}
          />
        </div>
      </details>

      {canCurate && (
        <>
          <SearchAssistSection
            assistBusy={assist.assistBusy}
            extractingUrl={assist.extractingUrl}
            assistError={assist.assistError}
            assistResult={assist.assistResult}
            lastKeywords={assist.lastKeywords}
            prefillApplied={prefillApplied}
            onUrlSubmit={(url) => void assist.runSearchAssist({ mode: "url", url })}
            onKeywordSearch={(keywords) => void assist.runSearchAssist({ mode: "keywords", keywords })}
            onExtractUrl={(url) => void assist.runSearchAssist({ mode: "url", url }, url)}
            onRerun={onRerun ? handleRerun : undefined}
          />

          <p className="mt-2 mb-1 text-[length:var(--fs-caption)]" data-testid="data-source-required-guidance">
            {t("guidance")}
          </p>
          <h3 className="text-[length:var(--fs-body)] mt-3 mb-1">{t("registerReference")}</h3>
          <p className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("formHint")}</p>
          {activeReference && (
            <p
              role="status"
              data-testid="external-reference-active"
              className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--green-fg)]"
            >
              {t("referenceActive", { source: activeReference.source_label })}
            </p>
          )}
          {prefillApplied && (
            <p
              role="status"
              data-testid="reference-prefill-applied"
              className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--green-fg)]"
            >
              {ta("prefillApplied")}
            </p>
          )}
          <ReferenceFormFields
            refForm={refForm}
            updateField={updateField}
            busy={busy}
            canSubmitReference={canSubmitReference}
            onSubmit={() => void saveReference()}
          />
          {saved && (
            <p role="status" className="mt-0 mb-2 text-[length:var(--fs-caption)] text-[color:var(--green-fg)]">
              {t("referenceSaved")}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-0 mb-2 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
              {error}
            </p>
          )}
          {rerunBlocked && (
            <p
              role="alert"
              data-testid="rerun-blocked-unrecorded"
              className="mt-0 mb-2 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]"
            >
              {t("recordFirstWarning")}
            </p>
          )}
          <button type="button" className="btn-primary" disabled={!onRerun} onClick={() => handleRerun()}>
            {t("rerunAfterReference")}
          </button>
        </>
      )}
    </section>
  );
}
