"use client";

// CommitteeLocaleStatus — the read-path badge for localized committee
// minutes (ADR-0230 / design 2026-12-16-llm-output-locale §7.5, §8).
//
// Shows the shared LocaleFallbackBadge when the served text is a locale
// fallback, machine-translated or stale, and a legacy-minutes notice (Korean
// badge + regenerate action) when the stored draft predates the localized
// write path. Old minutes are never rewritten in place: regeneration creates
// a new draft through the session's own edit path.
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LocaleFallbackBadge } from "./LocaleFallbackBadge.tsx";
import { LocalizationRequestControl } from "./LocalizationRequestControl.tsx";
import type { LocalizationMeta } from "../lib/committee-minutes-view.ts";

export interface CommitteeLocaleStatusProps {
  localization?: LocalizationMeta | null;
  legacyMinutes?: boolean;
  confirmed?: boolean;
  /** POST endpoint of the minutes route; when present the legacy notice
   * offers the regenerate action. */
  regenerateUrl?: string;
  /** Called after a successful regenerate POST so the caller can refetch. */
  onRegenerated?: () => void;
  className?: string;
}

export function CommitteeLocaleStatus({
  localization,
  legacyMinutes,
  confirmed,
  regenerateUrl,
  onRegenerated,
  className,
}: CommitteeLocaleStatusProps) {
  const t = useTranslations("common.localeFallback");
  const uiLocale = useLocale();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const fallbacks = localization?.fallbacks ?? [];
  const stale = localization?.stale ?? [];
  const provenance = localization?.provenance ?? {};
  const machine = Object.values(provenance).includes("machine_translated");
  const fallbackPath = fallbacks[0];
  const servedLocale = fallbackPath ? localization?.served?.[fallbackPath] : localization?.requested;
  const showBadge = fallbacks.length > 0 || stale.length > 0 || machine;
  if (!showBadge && !legacyMinutes) return null;

  const regenerate = async () => {
    if (!regenerateUrl || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const sep = regenerateUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${regenerateUrl}${sep}locale=${encodeURIComponent(uiLocale)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ regenerate: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onRegenerated?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center gap-2 mb-2 ${className ?? ""}`.trim()}
      data-testid="committee-locale-status"
    >
      {showBadge && (
        <LocaleFallbackBadge
          isFallback={fallbacks.length > 0}
          requestedLocale={localization?.requested ?? uiLocale}
          servedLocale={servedLocale ?? uiLocale}
          status={stale.length > 0 ? "stale" : "fresh"}
          provenance={machine ? "machine_translated" : "generated"}
        />
      )}
      <LocalizationRequestControl request={localization?.request ?? null} />
      {legacyMinutes && (
        <>
          <span className="status-chip status-amber" data-testid="committee-legacy-badge">
            {t("legacyMinutesBadge")}
          </span>
          <span className="text-[length:var(--fs-caption)]" data-testid="committee-legacy-notice">
            {t("legacyMinutesNotice")}
          </span>
          {regenerateUrl && !confirmed && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              data-testid="committee-legacy-rerun"
              disabled={busy}
              onClick={() => void regenerate()}
            >
              {t("legacyMinutesRerun")}
            </button>
          )}
          {failed && (
            <span role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
              {t("stale")}
            </span>
          )}
        </>
      )}
    </div>
  );
}
