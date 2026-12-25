"use client";

// StoredCagrValue — the one place a stored `consistency.bottomUpCagr` is rendered
// (design 2026-12-13-cagr-leg-segmentation §3.4.2). A single-trend matrix shows the
// rate as it always did; a reversed composite shows the LAST leg together with every
// leg and its years, because that number alone would read as the whole-period CAGR;
// a non-finite value reads as not measured instead of "NaN%".
import { useTranslations } from "next-intl";
import { cagrLegsText, cagrPctText, storedCagrView, type StoredCagrSource } from "../../../lib/sizing-cagr-display.ts";

export function StoredCagrValue({ consistency, className }: { consistency: StoredCagrSource; className?: string }) {
  const t = useTranslations("components.sizingCagr");
  const view = storedCagrView(consistency);
  const headline = cagrPctText(view);
  if (headline === null) {
    return <span className={className}>{t("notMeasured")}</span>;
  }
  if (!view.legOnly) {
    return <span className={className}>{headline}</span>;
  }
  return (
    <span className={className}>
      {headline}
      <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] ml-1">
        {t("lastLegOnly", { year: view.breakPeriod ?? "" })} — {cagrLegsText(view.legs)}
      </span>
    </span>
  );
}

/** The leg list on its own, for a notes cell that already prints the label. */
export function StoredCagrLegs({ consistency }: { consistency: StoredCagrSource }) {
  const t = useTranslations("components.sizingCagr");
  const view = storedCagrView(consistency);
  if (!view.legOnly) return null;
  return (
    <>
      {t("lastLegOnly", { year: view.breakPeriod ?? "" })} — {cagrLegsText(view.legs)}
    </>
  );
}
