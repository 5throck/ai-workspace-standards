// Shared label utilities + the §4 Korean surfaces that stay Korean by design
// (design 2026-10-23-i18n-ui-adoption). Display vocabulary that used to live here as
// Korean maps moved to `common.*` catalog keys pinned in lib/label-keys.ts (T3-6);
// render sites resolve those keys with the ROOT translator.
//
// Kept here:
//   - resolveLabel/labelText/LabelResult: the generic "unknown key never shows raw" helpers
//     (RawKey's disclosure contract). New code should prefer catalog keys via label-keys.ts.
//   - localizeMessage/localizeRequirement: server-English → Korean rewriters at the
//     data boundary (lib/api.ts, ClosureModal fallback) — §4 server-message passthrough.
//   - GLOSSARY_CATEGORY_LABEL: still consumed by app/glossary/page.tsx (extraction pending).
// Client-safe: NO imports (consumed by client components).

import { blockerMessageKey } from "./process-blocker-keys.ts";
import { catalogText } from "./localization/prose.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";

function lb(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.labels.${suffix}`, params);
}

/** Result of `resolveLabel`: `label` is what the UI shows; `raw` goes only into a developer-details disclosure. */
export interface LabelResult {
  label: string;
  raw: string;
  /** True when no map entry matched (label is the placeholder, never the raw key). */
  isFallback: boolean;
}

/** INTERIM-WORDING Q7: neutral placeholder for an unmapped key ("unclassified" option of the design). */
export const UNCLASSIFIED_LABEL = catalogText("ko", "components.labels.unclassified");
/** Shown for an absent (null/empty) value. */
export const EMPTY_LABEL = catalogText("ko", "components.labels.empty");

/** Look `key` up in `map`. Never returns the raw key as the label and never returns blank. */
export function resolveLabel(map: Readonly<Record<string, string>>, key: string | null | undefined): LabelResult {
  const raw = (key ?? "").trim();
  if (!raw) return { label: EMPTY_LABEL, raw: "", isFallback: true };
  const hit = Object.hasOwn(map, raw) ? map[raw] : undefined;
  return hit ? { label: hit, raw, isFallback: false } : { label: UNCLASSIFIED_LABEL, raw, isFallback: true };
}

/** Convenience: only the display text of `resolveLabel`. */
export function labelText(map: Readonly<Record<string, string>>, key: string | null | undefined): string {
  return resolveLabel(map, key).label;
}

/** Known English system messages → Korean. Unknown text passes through unchanged. */
const MESSAGE_RULES: Array<[RegExp, string]> = [
  [/LLM provider is not configured[^.]*\.?/i, lb("ko", "messages.llmNotConfigured")],
  [/Administrator role required\.?/i, lb("ko", "messages.adminRequired")],
  [/Request failed\.?/i, lb("ko", "messages.requestFailed")],
  [/Failed to fetch\.?/i, lb("ko", "messages.failedToFetch")],
];

export function localizeMessage(message: string, locale: unknown = "ko"): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  if (loc !== defaultLocale) return message;
  for (const [re, ko] of MESSAGE_RULES) if (re.test(message)) return ko;
  return (
    localizeRequirement(message)
      // closure.repository.ts의 영어 전제조건 문구 → 한글 (레코드 키는 common.closureRecord.* 키가 처리)
      .replace(/The latest S12 transition decision must be '([a-z_]+)'\.?/g, (_m, key: string) => {
        const term = catalogText("ko", `common.transitionDecision.${key}`) || key;
        return lb("ko", "transitionSentence", { value: term === `common.transitionDecision.${key}` ? key : term });
      })
  );
}

/** Stage requirement text coming from the process spec: keep the meaning, drop set notation. */
export function localizeRequirement(text: string, locale: unknown = "ko"): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  if (loc !== defaultLocale) return text;
  return (
    text
      // ADR-0167: the backend blocker carries an English parenthetical next to the Korean wording
      .replace(/\s*\(establishment mode not chosen(?:,\s*ADR-0167)?\)/gi, "")
      // raw enum token glued to Korean text, e.g. "기회 선택(selected)" -> "기회 선택"
      .replace(/(?<=[\uAC00-\uD7A3])\s*\([a-z]+(?:_[a-z]+)*\)/g, "")
      // lower-case gate id opening a parenthetical, e.g. "(fs 진행 입력)" -> "(FS 진행 입력)"
      .replace(
        /\((screening|pre_fs|target_screening|fs|dd|entity_ic|group_ic)(?=\s)/g,
        (_m, g: string) => `(${KO_GATE_NAME[g] ?? g}`,
      )
      .replace(/origin\s*∈\s*\{\s*internal\s*,\s*joint\s*\}/g, lb("ko", "requirement.internalJointOnly"))
      .replace(/gate_decision\(kill\)/g, lb("ko", "requirement.gateKillDecision"))
      .replace(/missing_artifacts/g, lb("ko", "requirement.missingArtifacts"))
      // S12 전환 결정 요건 문장의 raw 식별자 → 한국어 (사람이 읽는 용도)
      .replace(
        new RegExp(catalogText("ko", "components.labels.requirement.fiveTermsRegex"), "g"),
        lb("ko", "requirement.fiveTerms"),
      )
      .replace(/decided_by=venture-portfolio-ic/g, lb("ko", "requirement.decisionAuthority"))
      .replace(
        new RegExp(catalogText("ko", "components.labels.requirement.transitionLedgerRegex"), "g"),
        lb("ko", "requirement.transitionLedger"),
      )
  );
}

/**
 * Display text for an engine-reported blocker label. A label that is a registered stable blocker
 * (lib/process-blocker-keys.ts, ADR-0187 P3) resolves through the `processBlockers.*` catalog in the
 * active locale; anything else (free-form blocker prose) keeps the Korean rewriter.
 */
export function localizeBlocker(tr: (key: string) => string, text: string, stage?: string): string {
  const key = blockerMessageKey(text, stage);
  return key ? tr(key) : localizeRequirement(text);
}

// §4 (ko): gate display names embedded in spec-requirement rewriting above (KO_GATE_NAME) —
// display rendering resolves common.gate.* via lib/label-keys.ts GATE_LABEL_KEY instead.
const KO_GATE_NAME: Record<string, string> = {
  screening: catalogText("ko", "common.gate.screening"),
  pre_fs: catalogText("ko", "common.gate.pre_fs"),
  target_screening: catalogText("ko", "common.gate.target_screening"),
  fs: catalogText("ko", "common.gate.fs"),
  dd: catalogText("ko", "common.gate.dd"),
  entity_ic: catalogText("ko", "common.gate.entity_ic"),
  group_ic: catalogText("ko", "common.gate.group_ic"),
};

/** Shown for a null/empty fact on a detail surface (single path for "not recorded"). */
export const NOT_RECORDED_LABEL = catalogText("ko", "components.labels.notRecorded");

/** Display text for a possibly empty value; `empty` tells the caller to use the muted style. */
export function displayOrNotRecorded(
  value: string | number | null | undefined,
  locale = "ko",
): { text: string; empty: boolean } {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const notRecorded = loc === defaultLocale ? NOT_RECORDED_LABEL : catalogText(loc, "components.labels.notRecorded");
  if (value === null || value === undefined) return { text: notRecorded, empty: true };
  const text = String(value).trim();
  return text === "" ? { text: notRecorded, empty: true } : { text, empty: false };
}

/** Glossary category (glossary/_schema.yaml enum, stored lowercase; matched case-insensitively).
 *  Still consumed by app/glossary/page.tsx — extraction to common.* keys is a follow-up batch. */
export const GLOSSARY_CATEGORY_LABEL: Record<string, string> = {
  business: catalogText("ko", "components.labels.glossaryCategory.business"),
  financial: catalogText("ko", "components.labels.glossaryCategory.financial"),
  legal: catalogText("ko", "components.labels.glossaryCategory.legal"),
  technical: catalogText("ko", "components.labels.glossaryCategory.technical"),
  unit: catalogText("ko", "components.labels.glossaryCategory.unit"),
  industry: catalogText("ko", "components.labels.glossaryCategory.industry"),
};
export const glossaryCategoryLabel = (category: string | null | undefined, locale: unknown = "ko"): LabelResult => {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const key = (category ?? "").toLowerCase();
  if (loc === defaultLocale) return resolveLabel(GLOSSARY_CATEGORY_LABEL, key);
  const raw = (category ?? "").trim();
  if (!raw) return { label: EMPTY_LABEL, raw: "", isFallback: true };
  if (!key) return { label: UNCLASSIFIED_LABEL, raw, isFallback: true };
  if (Object.hasOwn(GLOSSARY_CATEGORY_LABEL, key)) {
    return { label: lb(loc, `glossaryCategory.${key}`), raw, isFallback: false };
  }
  return { label: catalogText(loc, "components.labels.unclassified"), raw, isFallback: true };
};

/** Show the English term only when it adds information (case/space-insensitive equal -> null). */
export function dedupTermNames(
  ko: string | null | undefined,
  en: string | null | undefined,
): { primary: string; secondary: string | null } {
  const k = (ko ?? "").trim();
  const e = (en ?? "").trim();
  if (!k) return { primary: e, secondary: null };
  if (!e || e.toLowerCase() === k.toLowerCase()) return { primary: k, secondary: null };
  return { primary: k, secondary: e };
}
