"use client";

// Locale compare controls for the dry-run session (ADR-0230 / design
// 2026-12-16-llm-output-locale §10): choose the output locale and optionally
// toggle a two-locale compare pair (default ko vs en). Server validates the
// pair against i18n/locales.json; this mirrors it for immediate feedback.
import { useTranslations } from "next-intl";
import { comparePairError, type DryRunLocaleOption } from "./dry-run-ui-lib.ts";

export interface LocaleCompareControlsProps {
  compareOn: boolean;
  localeA: string;
  localeB: string;
  options: DryRunLocaleOption[];
  onToggle: (on: boolean) => void;
  onChangeA: (code: string) => void;
  onChangeB: (code: string) => void;
}

export function LocaleCompareControls({
  compareOn,
  localeA,
  localeB,
  options,
  onToggle,
  onChangeA,
  onChangeB,
}: LocaleCompareControlsProps) {
  const t = useTranslations("pages.flows.dryRunSession");
  const pairError = compareOn ? comparePairError(localeA, localeB) : null;
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex items-center gap-1 text-[length:var(--fs-caption)]">
          <input
            type="checkbox"
            checked={compareOn}
            onChange={(e) => onToggle(e.target.checked)}
            aria-describedby="dry-run-locale-compare-note"
          />
          <span>{t("compareToggle")}</span>
        </label>
        <label className="text-[length:var(--fs-caption)]">
          <span className="block mb-0.5">{compareOn ? t("compareLocaleALabel") : t("outputLocaleLabel")}</span>
          <select
            className="sizing-new-input sizing-new-input-sm"
            value={localeA}
            onChange={(e) => onChangeA(e.target.value)}
            aria-label={compareOn ? t("compareLocaleALabel") : t("outputLocaleLabel")}
          >
            {options.map((o) => (
              <option key={o.code} value={o.code}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {compareOn && (
          <label className="text-[length:var(--fs-caption)]">
            <span className="block mb-0.5">{t("compareLocaleBLabel")}</span>
            <select
              className="sizing-new-input sizing-new-input-sm"
              value={localeB}
              onChange={(e) => onChangeB(e.target.value)}
              aria-label={t("compareLocaleBLabel")}
            >
              {options.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p
        id="dry-run-locale-compare-note"
        className="mt-1 mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
      >
        {t("compareHint")}
      </p>
      {pairError && (
        <p role="alert" className="mt-1 mb-0 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
          ✕ {pairError === "same" ? t("compareSameLocale") : t("compareInvalidLocale")}
        </p>
      )}
    </div>
  );
}
