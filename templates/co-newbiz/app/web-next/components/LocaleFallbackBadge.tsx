"use client";

// LocaleFallbackBadge (ADR-0230 / design 2026-12-16-llm-output-locale §7.5).
// Shows a semantic status chip on a field or section when the served text is
// a locale fallback, machine-translated, or stale after a source change.
// Existing status-chip component classes + semantic tokens only; text is in
// the common.localeFallback catalogs (ko master / en).
import { useLocale, useTranslations } from "next-intl";
import { getLocaleEntry } from "../i18n/config.ts";

/** Language display name in the UI locale (e.g. ko/en -> Korean/English in en). */
export function localeDisplayName(code: string, uiLocale: string): string {
  try {
    const names = new Intl.DisplayNames([uiLocale], { type: "language" });
    const name = names.of(code);
    if (typeof name === "string" && name.trim() !== "" && name !== code) return name;
  } catch {
    /* Intl.DisplayNames unavailable — fall through to the registry name */
  }
  const entry = getLocaleEntry(code);
  return entry?.englishName ?? code;
}

export interface LocaleFallbackBadgeProps {
  /** True when the served locale differs from the requested locale. */
  isFallback?: boolean;
  requestedLocale?: string | null;
  servedLocale?: string | null;
  status?: "fresh" | "stale" | string | null;
  provenance?: "generated" | "machine_translated" | "human_edited" | string | null;
  className?: string;
}

export function LocaleFallbackBadge({
  isFallback,
  requestedLocale,
  servedLocale,
  status,
  provenance,
  className,
}: LocaleFallbackBadgeProps) {
  const t = useTranslations("common");
  const uiLocale = useLocale();
  const badges: Array<{ kind: string; text: string; tone: string }> = [];
  if (isFallback && requestedLocale && servedLocale && requestedLocale !== servedLocale) {
    badges.push({
      kind: "fallback",
      text: t("localeFallback.fallback", {
        served: localeDisplayName(servedLocale, uiLocale),
        requested: localeDisplayName(requestedLocale, uiLocale),
      }),
      tone: "status-amber",
    });
  }
  if (provenance === "machine_translated") {
    badges.push({
      kind: "machine_translated",
      text: t("localeFallback.machineTranslated"),
      tone: "status-not-started",
    });
  }
  if (status === "stale") {
    badges.push({
      kind: "stale",
      text: t("localeFallback.stale"),
      tone: "status-red",
    });
  }
  if (badges.length === 0) return null;
  return (
    <span
      className={`flex flex-wrap items-center gap-1 ${className ?? ""}`.trim()}
      role="note"
      aria-label={t("localeFallback.regionLabel")}
      data-locale-badge-group=""
    >
      {badges.map((badge) => (
        <span key={badge.kind} className={`status-chip ${badge.tone}`} data-locale-badge={badge.kind}>
          {badge.text}
        </span>
      ))}
    </span>
  );
}
