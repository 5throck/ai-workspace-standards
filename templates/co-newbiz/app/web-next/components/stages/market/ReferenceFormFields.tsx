"use client";

// External-reference form fields for DataSourceRequiredNotice (design
// 2026-12-15-s1-search-source-acquisition D-9/D-12). Extracted so the notice
// component stays within the file-length limit; behavior is unchanged.
import { useTranslations } from "next-intl";
import type { RefForm, RefGeography } from "./externalReferenceForm.ts";

export interface ReferenceFormFieldsProps {
  refForm: RefForm;
  updateField: <K extends keyof RefForm>(key: K, value: RefForm[K]) => void;
  busy: boolean;
  canSubmitReference: boolean;
  onSubmit: () => void;
}

export function ReferenceFormFields({
  refForm,
  updateField,
  busy,
  canSubmitReference,
  onSubmit,
}: ReferenceFormFieldsProps) {
  const tcPanel = useTranslations("stages.s1.calibrationPanel");
  const ts = useTranslations("market.sizing");
  const tc = useTranslations("common");
  const t = useTranslations("stages.s1.dataSourceRequired");

  return (
    <form
      className="sizing-new-form mb-2"
      aria-label={t("registerReference")}
      data-testid="data-source-required-reference-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{tcPanel("sourceReportNameInstitution")}</span>
          <input
            name="source_label"
            value={refForm.source_label}
            onChange={(e) => updateField("source_label", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 14rem)" }}
            required
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{tcPanel("urlOptional")}</span>
          <input
            name="source_url"
            value={refForm.source_url}
            onChange={(e) => updateField("source_url", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 12rem)" }}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{ts("geography.label")}</span>
          <select
            name="market_geography"
            aria-label={ts("geography.label")}
            value={refForm.market_geography}
            onChange={(e) => updateField("market_geography", e.target.value as RefGeography)}
            className="sizing-new-input sizing-new-input-sm"
            required
            data-testid="external-reference-geography"
          >
            <option value="">{ts("geography.required")}</option>
            <option value="domestic">{ts("geography.domestic")}</option>
            <option value="global">{ts("geography.global")}</option>
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{ts("pinning.originalYear")}</span>
          <input
            name="base_year"
            value={refForm.base_year}
            onChange={(e) => updateField("base_year", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 5rem)" }}
            placeholder="2026"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{ts("pinning.originalSize")}</span>
          <input
            name="base_size_b"
            value={refForm.base_size_b}
            onChange={(e) => updateField("base_size_b", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 7rem)" }}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{tcPanel("targetYear")}</span>
          <input
            name="target_year"
            value={refForm.target_year}
            onChange={(e) => updateField("target_year", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 5rem)" }}
            required
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{tcPanel("externalCagr")}</span>
          <input
            name="external_cagr_pct"
            value={refForm.external_cagr_pct}
            onChange={(e) => updateField("external_cagr_pct", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 7rem)" }}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{tcPanel("sizeOptional")}</span>
          <input
            name="external_size_b"
            value={refForm.external_size_b}
            onChange={(e) => updateField("external_size_b", e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 8rem)" }}
          />
        </label>
        <button type="submit" className="btn-ghost btn-sm" disabled={!canSubmitReference}>
          {busy ? tc("saving") : tc("record")}
        </button>
      </div>
    </form>
  );
}
