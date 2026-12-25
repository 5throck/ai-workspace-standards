// Metadata helper for stored class-3 (human-entered) or legacy text that is
// displayed without a localized_content row. Shapes the same `_localization`
// metadata as the manifest read path so LocalizedContentStatus can render an
// honest fallback/language badge (design 2026-12-19-multilingual-coverage §5).
import { defaultLocale, type Locale } from "../../i18n/config.ts";
import type { LocalizationMetadata, LocalizedProvenance, OverlaidPayload } from "./read.ts";

export function storedTextLocalization(
  requested: Locale,
  sourceLocale: string | null | undefined,
  paths: readonly string[],
  provenance: LocalizedProvenance = "human_edited",
): LocalizationMetadata {
  const servedLocale = (sourceLocale ?? defaultLocale) as Locale;
  const served: Record<string, Locale> = {};
  const provenanceMap: Record<string, LocalizedProvenance> = {};
  for (const path of paths) {
    served[path] = servedLocale;
    provenanceMap[path] = provenance;
  }
  return {
    requested,
    served,
    fallbacks: servedLocale !== requested ? [...paths] : [],
    stale: [],
    provenance: provenanceMap,
  };
}

/** Attach stored-text localization metadata to a response copy. Returns a new
 * object; the input is never mutated. */
export function attachStoredTextLocalization<T extends Record<string, unknown>>(
  payload: T,
  localization: LocalizationMetadata,
): OverlaidPayload<T> {
  return { ...payload, _localization: localization } as OverlaidPayload<T>;
}
