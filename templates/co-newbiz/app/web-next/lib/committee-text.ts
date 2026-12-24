// Committee deterministic text helpers (ADR-0230 / design
// 2026-12-16-llm-output-locale §8, §12 row 12).
//
// Every code-built committee sentence (turn mechanics, fallback agenda /
// minutes labels, server-rendered minutes markdown, deterministic seat
// position templates) is a `payload.committee.*` catalog entry rendered in the
// caller's output locale. JSON keys, enum values, ids and marker tokens are
// never translated here.
import { defaultLocale, type Locale } from "../i18n/config.ts";
import { catalogText } from "./localization/prose.ts";
import { translateProseValue } from "./localization/server-prose.ts";
import { encodeProseRef, prose, type ProseParams, type ProseRef, type ProseValue } from "./localization/prose.ts";

/** Catalog key under the committee namespace. */
export function committeeCode(suffix: string): string {
  return `payload.committee.${suffix}`;
}

/** Render a `payload.committee.*` catalog entry in one locale (fallback ko). */
export function committeeText(locale: string | null | undefined, suffix: string, params: ProseParams = {}): string {
  return translateProseValue(prose(committeeCode(suffix), params), locale ?? defaultLocale);
}

/** Build a persisted prose reference (`code + params`) for a committee string. */
export function committeeProse(suffix: string, params: ProseParams = {}): ProseRef {
  return prose(committeeCode(suffix), params);
}

/** JSON-encoded ProseRef for storage in a TEXT column (turn utterance). */
export function encodeCommitteeProse(suffix: string, params: ProseParams = {}): string {
  return encodeProseRef(committeeProse(suffix, params));
}

/** Queue of deterministic candidates without a catalog entry pass through. */
export function renderCommitteeValue(value: ProseValue, locale?: string | null): string {
  return translateProseValue(value, locale ?? defaultLocale);
}

/** Seat display name in a locale from the common.committee.seat.* catalog. */
export function seatDisplayNameIn(locale: string | null | undefined, key: string, labelKey?: string): string {
  const loc = (locale ?? defaultLocale) || defaultLocale;
  if (!labelKey) return key;
  const text = catalogText(loc, labelKey);
  return text && text !== labelKey ? text : key;
}

export type CommitteeLocale = Locale;
