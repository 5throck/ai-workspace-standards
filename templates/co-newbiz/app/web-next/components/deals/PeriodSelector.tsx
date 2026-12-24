"use client";

// Period scope selector for the /deals board (design
// 2026-12-13-deals-period-grouping §3 decision 3, §4 wire). Single-select, in the
// SAME `filters` slot as the existing chips (SectionToolbar — the R3 rule forbids
// a margin-left:auto workaround), rendered with the shared FilterChip
// (`<button aria-pressed>`) so it looks and behaves like the chips beside it.
//
// Above PERIOD_CHIP_LIMIT month chips the row would overflow, so it becomes a
// year select + a month select (design §3.2, threshold 12).
import { useTranslations } from "next-intl";
import { FilterChip } from "../ui.tsx";
import { boardNow, type PeriodOptions, periodSelectorMode, SCOPE_ALL, yearLabel } from "../../lib/deal-period.ts";

export interface PeriodSelectorProps {
  scopeId: string;
  options: PeriodOptions;
  locale: string;
  onChange: (scopeId: string) => void;
}

export function PeriodSelector({ scopeId, options, locale, onChange }: PeriodSelectorProps) {
  const t = useTranslations("pages.deals");
  const tc = useTranslations("common");
  const nowYear = boardNow().year;

  if (periodSelectorMode(options.months.length) === "select") {
    // Month options carry their own year ("2026-11"), so a month choice is a
    // complete scope on its own; the year select selects a whole year.
    const monthValue = /^\d{4}-\d{2}$/.test(scopeId) ? scopeId : "";
    const yearValue = /^\d{4}/.test(scopeId) ? scopeId.slice(0, 4) : "";
    return (
      <span className="flex flex-wrap items-center gap-1">
        <span className="section-meta">{t("periodLabel")}</span>
        <select
          aria-label={t("periodYearAria")}
          className="sizing-new-input sizing-new-input-sm"
          value={yearValue}
          onChange={(e) => onChange(e.target.value === "" ? SCOPE_ALL : e.target.value)}
        >
          <option value="">{t("periodAllYears")}</option>
          {options.years.map((year) => (
            <option key={year} value={String(year)}>
              {yearLabel(year, locale)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("periodMonthAria")}
          className="sizing-new-input sizing-new-input-sm"
          value={monthValue}
          onChange={(e) => onChange(e.target.value === "" ? SCOPE_ALL : e.target.value)}
        >
          <option value="">{t("periodAllMonths")}</option>
          {options.months.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </span>
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: scope chips reuse the board's chip-row DOM — the filter group beside it carries the same shape
    <span role="group" aria-label={t("periodGroup")} className="flex flex-wrap items-center gap-1">
      <span className="section-meta">{t("periodLabel")}</span>
      <FilterChip selected={scopeId === SCOPE_ALL} onClick={() => onChange(SCOPE_ALL)}>
        {tc("all")}
      </FilterChip>
      {options.years.map((year) => (
        <FilterChip key={year} selected={scopeId === String(year)} onClick={() => onChange(String(year))}>
          {year === nowYear ? t("periodThisYear") : yearLabel(year, locale)}
        </FilterChip>
      ))}
      {options.months.map((id) => (
        <FilterChip key={id} selected={scopeId === id} onClick={() => onChange(id)}>
          {id}
        </FilterChip>
      ))}
    </span>
  );
}
