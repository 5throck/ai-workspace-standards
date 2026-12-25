"use client";

// LocalizedContentStatus — shared read-path badge for localized artifacts
// (ADR-0230 / design 2026-12-16-llm-output-locale §7.5, §8, §12 rows 13-15).
// Shows the LocaleFallbackBadge when the served text is a locale fallback,
// machine-translated, or stale, and a legacy-prose notice (Korean badge +
// regenerate action) when the stored artifact predates the localized write
// path. Old artifacts are never rewritten in place: regenerating appends a
// new version through the artifact's own write path.
import { useTranslations } from "next-intl";
import { LocaleFallbackBadge } from "./LocaleFallbackBadge.tsx";
import { LocalizationRequestControl, type LocalizationRequestLike } from "./LocalizationRequestControl.tsx";

export interface LocalizationLike {
  requested?: string | null;
  served?: Record<string, string>;
  fallbacks?: string[];
  stale?: string[];
  provenance?: Record<string, string>;
  request?: LocalizationRequestLike | null;
}

export interface LegacyProseLike {
  legacy?: boolean;
  fields?: string[];
  language?: string | null;
}

export function LocalizedContentStatus({
  localization,
  legacyProse,
  onRerun,
  canRequestOverride,
  className,
}: {
  localization?: LocalizationLike | null;
  legacyProse?: LegacyProseLike | null;
  onRerun?: () => void;
  canRequestOverride?: boolean;
  className?: string;
}) {
  const t = useTranslations("common.localeFallback");
  const fallbacks = localization?.fallbacks ?? [];
  const stale = localization?.stale ?? [];
  const provenance = localization?.provenance ?? {};
  const machine = Object.values(provenance).includes("machine_translated");
  const fallbackPath = fallbacks[0];
  const servedLocale = fallbackPath ? localization?.served?.[fallbackPath] : localization?.requested;
  const showBadge = fallbacks.length > 0 || stale.length > 0 || machine;
  const legacy = legacyProse?.legacy === true;
  if (!showBadge && !legacy) return null;
  return (
    <div
      className={`flex flex-wrap items-center gap-2 mb-2 ${className ?? ""}`.trim()}
      data-testid="localized-content-status"
    >
      {showBadge && (
        <LocaleFallbackBadge
          isFallback={fallbacks.length > 0}
          requestedLocale={localization?.requested ?? null}
          servedLocale={servedLocale ?? null}
          status={stale.length > 0 ? "stale" : "fresh"}
          provenance={machine ? "machine_translated" : "generated"}
        />
      )}
      <LocalizationRequestControl request={localization?.request ?? null} canRequestOverride={canRequestOverride} />
      {legacy && (
        <>
          <span className="status-chip status-amber" data-testid="legacy-prose-badge">
            {t("legacyProseBadge")}
          </span>
          <span className="text-[length:var(--fs-caption)]" data-testid="legacy-prose-notice">
            {t("legacyProseNotice")}
          </span>
          {onRerun && (
            <button type="button" className="btn-ghost btn-sm" data-testid="legacy-prose-rerun" onClick={onRerun}>
              {t("legacyProseRerun")}
            </button>
          )}
        </>
      )}
    </div>
  );
}
