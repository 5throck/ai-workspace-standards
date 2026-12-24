// @version 1.0.0
/**
 * ADR-0172 amendment 2026-10-14 (3): a company profile generated while external search returned nothing carries
 * qualitative text (strengths, weaknesses, assessment, SWOT, competitors) that is an LLM guess. The pipeline marks
 * it through the existing `degraded` field with this reason prefix so screens can show a warning chip and the S3
 * holding check can treat that text as unverified. Stored historical profiles are never rewritten.
 */
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { catalogText, legacyKoText } from "./localization/prose.ts";
import { isProseRef, type ProseValue } from "./localization/prose.ts";

export const NO_RESEARCH_DEGRADED_PREFIX = legacyKoText("payload.s3.company_profile.degraded.prefix");

export interface DartGroundingInfo {
  found: boolean;
  years: string;
  accounts: number;
}

const NO_RESEARCH_PREFIXES = [
  catalogText("ko", "payload.s3.company_profile.degraded.prefix"),
  catalogText("en", "payload.s3.company_profile.degraded.prefix"),
];

/**
 * No-search degraded reason. The prefix is load-bearing for isNoResearchDegraded
 * (chip suppression, analyst-edit clearing, holding-check evidence labels, structural tests).
 */
export function noResearchDegradedReason(
  causes: string[],
  searchConfigured: boolean,
  dart?: DartGroundingInfo,
  locale?: string | null,
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const why =
    causes.length > 0
      ? ` (${causes.join(", ")})`
      : searchConfigured
        ? ""
        : catalogText(loc, "payload.s3.company_profile.degraded.no_research_why_unconfigured");
  if (dart?.found) {
    return catalogText(loc, "payload.s3.company_profile.degraded.no_research_with_dart", {
      why,
      years: dart.years,
      accounts: dart.accounts,
    });
  }
  return catalogText(loc, "payload.s3.company_profile.degraded.no_research_no_dart", { why });
}

export function isNoResearchDegraded(degraded: ProseValue | null | undefined): boolean {
  if (isProseRef(degraded)) {
    return degraded.code.startsWith("payload.s3.company_profile.degraded.no_research");
  }
  return typeof degraded === "string" && NO_RESEARCH_PREFIXES.some((prefix) => degraded.startsWith(prefix));
}

/** Chip wording for a degraded profile (icon is added by the component). With dartGrounded the label
 * distinguishes the DART-grounded split (financial analysis kept on disclosure data, only qualitative
 * items unverified); the full reason stays the chip title, so the year/account detail is one hover away. */
export function degradedChip(
  degraded: ProseValue,
  dartGrounded?: boolean,
  locale?: string | null,
): { label: string; hint: string } {
  const loc = isLocale(locale) ? locale : defaultLocale;
  if (!isNoResearchDegraded(degraded)) {
    return {
      label: catalogText(loc, "payload.s3.company_profile.degraded.chip.fallback_label"),
      hint: catalogText(loc, "payload.s3.company_profile.degraded.chip.fallback_hint"),
    };
  }
  return dartGrounded
    ? {
        label: catalogText(loc, "payload.s3.company_profile.degraded.chip.no_search_dart_label"),
        hint: catalogText(loc, "payload.s3.company_profile.degraded.chip.no_search_hint"),
      }
    : {
        label: catalogText(loc, "payload.s3.company_profile.degraded.chip.no_search_label"),
        hint: catalogText(loc, "payload.s3.company_profile.degraded.chip.no_search_hint"),
      };
}
