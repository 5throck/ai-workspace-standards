// Client-safe display helpers for the 3-stage review surface (critique
// 2026-10-09, items 1/5/6/7). Client-safe only: no server modules (bun:sqlite)
// may be pulled into the bundle. The review-item-keys catalog is pure
// constants, so importing it stays client-safe.
import { REVIEW_ITEM_KEYS, isReviewItemKey, type ReviewItemKey } from "./review-item-keys.ts";
import { defaultLocale, isLocale, localeEntries } from "../../i18n/config.ts";
import { catalogText } from "../localization/prose.ts";
//
// Boundary: this file only re-words AI 1st's deterministic English templates
// into Korean for display. It never changes what a reason MEANS, never turns a
// "could not verify" into anything softer, and never adds a pass/score.
// Stored review rows (and their content hashes) are untouched; unknown text
// (AI 2nd output, future templates) falls through unchanged.

type Loc = string | null | undefined;
function rd(locale: Loc, suffix: string, params: Record<string, string | number> = {}): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  return catalogText(loc, `components.reviewDisplay.${suffix}`, params);
}

export type BucketKey = "verified" | "could_not_verify" | "needs_judgement";

/** Korean bucket titles are fixed by the dissent condition (item 5); English is tooltip-only.
 * The locale keys come from the registry; `en` stays available for the audit tooltip. */
const BUCKET_TITLE_KEYS: Record<BucketKey, string> = {
  verified: "review.buckets.verified",
  could_not_verify: "review.buckets.couldNotVerify",
  needs_judgement: "review.buckets.needsJudgement",
};
const BUCKET_TITLE_LOCALES = localeEntries.filter((e) => e.status !== "retired").map((e) => e.code);
export const BUCKET_TITLE = Object.fromEntries(
  (Object.keys(BUCKET_TITLE_KEYS) as BucketKey[]).map((bucket) => [
    bucket,
    Object.fromEntries(BUCKET_TITLE_LOCALES.map((code) => [code, catalogText(code, BUCKET_TITLE_KEYS[bucket])])),
  ]),
) as Record<BucketKey, Record<string, string> & { ko: string; en: string }>;

const GATE_IDS = [
  "screening",
  "pre_fs",
  "target_screening",
  "fs",
  "dd",
  "entity_ic",
  "group_ic",
  "transition",
] as const;
/** Gate display names (the lowercase ids are internal identifiers). */
export const GATE_DISPLAY: Record<string, string> = Object.fromEntries(
  GATE_IDS.map((id) => [id, catalogText("ko", `components.reviewDisplay.gate.${id}`)]),
);
export const gateDisplayName = (id: string, locale: Loc = "ko"): string =>
  (GATE_IDS as readonly string[]).includes(id) ? rd(locale, `gate.${id}`) : id;

function gateIdRegex(): RegExp {
  // Legacy stored Korean recognizer: the needles are the ko master patterns in
  // every viewer locale.
  const hold = catalogText("ko", "components.reviewDisplay.gateScan.holdNeedle");
  const word = catalogText("ko", "components.reviewDisplay.gateScan.gateWord");
  const ids = "screening|pre_fs|target_screening|fs|dd|entity_ic|group_ic";
  return new RegExp(`\\b(${ids})\\b(?= (?:${hold}|${word}))`, "g");
}
/** Replace internal gate ids that precede "진행 HOLD" / "게이트" with display names. */
export const withGateNames = (text: string, locale: Loc = "ko"): string =>
  text.replace(gateIdRegex(), (g) => gateDisplayName(g, locale));

/** Drop blank and punctuation-only entries so an empty list never renders as a dangling label. */
export const cleanList = (xs: readonly (string | null | undefined)[] | null | undefined): string[] =>
  (xs ?? []).map((x) => (x ?? "").trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `보완 필요:` blocker text from a HOLD verdict; never renders an empty list. */
export function holdBlockerText(
  gate: string,
  missing: readonly (string | null | undefined)[] | null | undefined,
  locale?: string | null,
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const list = cleanList(missing).join(", ") || catalogText(loc, "payload.process_flow.hold_missing_fallback");
  return catalogText(loc, "payload.process_flow.hold_blocker", { gate, missing: list });
}

/** Join blocker strings: trims blanks and repairs a dangling "보완 필요:" label. */
export function joinBlockers(blockers: readonly string[] | null | undefined, locale: Loc = "ko"): string {
  const need = rd(locale, "tidy.needLabel");
  const fallback = rd(locale, "tidy.fallbackReason");
  const dangling = new RegExp(`${escapeRegExp(need)}:\\s*[.]*$`);
  return cleanList(blockers)
    .map((b) => (dangling.test(b) ? b.replace(dangling, `${need}: ${fallback}`) : b))
    .join(" / ");
}

interface ItemLike {
  claim: string;
  reason: string;
  evidence_ref?: string;
  /** Locale key from the catalog (review-item-keys.ts); absent on legacy rows. */
  key?: string;
  params?: Record<string, unknown>;
}

/**
 * Resolve a keyed review item to its next-intl message id + params (Fix 3,
 * design 2026-11-06 PR3). Returns null when the item has no catalog key —
 * legacy rows fall back to `localizeItem` (ko) / raw stored text (en).
 * `localizeItem` remains the LEGACY fallback and is unchanged.
 */
export function resolveKeyedItem(
  it: Partial<ItemLike>,
): { messageId: ReviewItemKey; params: Record<string, unknown> } | null {
  if (!it.key || !isReviewItemKey(it.key)) return null;
  return { messageId: it.key, params: it.params ?? {} };
}

/** Non-null marker for the UI: this item renders via next-intl, not localizeItem. */
export const REVIEW_KEY_HINT = REVIEW_ITEM_KEYS.ai2FreeText;
export interface LocalizedItem {
  claim: string;
  reason: string;
  /** True when a catalog entry matched (false = shown as authored). */
  localized: boolean;
}

const stripDot = (s: string): string => s.replace(/\.+\s*$/, "");

/** Display-only repair of stored reason text: an empty "보완 필요:" payload gets the
 *  "근거 확인" wording, an empty "누락된 산출물" clause is omitted, and ".." collapses to ".". */
export function tidyReasonText(text: string, locale: Loc = "ko"): string {
  const missingLabels = [
    catalogText("ko", "components.reviewDisplay.tidy.missingLabel"),
    catalogText("en", "components.reviewDisplay.tidy.missingLabel"),
    "Missing",
  ]
    .filter((v, i, arr) => v && arr.indexOf(v) === i)
    .map(escapeRegExp)
    .join("|");
  const need = rd(locale, "tidy.needLabel");
  const fallback = rd(locale, "tidy.fallbackReason");
  return text
    .replace(new RegExp(`\\s*(?:${missingLabels}):\\s*[.,;\\s]*$`, "g"), "")
    .replace(new RegExp(`${escapeRegExp(need)}:\\s*[.,;\\s]*(?=\\/|$)`, "g"), `${need}: ${fallback}`)
    .replace(/(?<!\.)\.\.(?!\.)/g, ".")
    .trim();
}

/** Internal review-domain ids -> Korean labels (never show the raw id or "?"). */
export const REVIEW_DOMAIN_LABEL: Record<string, string> = {
  functional: catalogText("ko", "components.reviewDisplay.domain.functional"),
  technical: catalogText("ko", "components.reviewDisplay.domain.technical"),
  industry: catalogText("ko", "components.reviewDisplay.domain.industry"),
  region: catalogText("ko", "components.reviewDisplay.domain.region"),
};
export const reviewDomainLabel = (d: string | null | undefined, locale: Loc = "ko"): string | null =>
  d && d !== "none" ? (Object.hasOwn(REVIEW_DOMAIN_LABEL, d) ? rd(locale, `domain.${d}`) : d) : null;

/** Localized text for AI 2nd "not performed" claims/reasons (lib/review/ai-second.ts, domains.ts). Unknown -> unchanged. */
export function localizeNotPerformedReason(text: string, locale: Loc = "ko"): string {
  let m: RegExpExecArray | null;
  const domain = (d: string): string => reviewDomainLabel(d, locale) ?? d;
  const namesOf = (raw: string): string =>
    raw
      .split(/,\s*/)
      .map((d) => domain(d))
      .join(", ");
  if (text === "AI 1st found structural gaps (incomplete or locked stages); nothing worth cross-domain review yet")
    return rd(locale, "notPerformed.structuralGaps");
  if (text === "No stage of this gate has been reached yet; there is nothing to review cross-domain")
    return rd(locale, "notPerformed.noStageReached");
  if (text === "LLM provider is not configured") return rd(locale, "notPerformed.llmNotConfigured");
  m = /^monthly token cap reached \(used (\d+) of (\d+)\)$/.exec(text);
  if (m) return rd(locale, "notPerformed.monthlyCap", { used: m[1], cap: m[2] });
  if (/^LLM call failed(?::|$)/.test(text)) return rd(locale, "notPerformed.llmCallFailed");
  if (text === "reviewer output was not valid after one retry") return rd(locale, "notPerformed.invalidOutput");
  if (text === "reviewer domain unresolved") return rd(locale, "notPerformed.reviewerDomainUnresolved");
  m = /^no cross-domain reviewer: authors span (.*) and the default reviewer domain (\S+) is among them$/.exec(text);
  if (m) {
    return rd(locale, "notPerformed.noReviewerDefault", {
      names: namesOf(m[1]),
      defaultDomain: domain(m[2]),
    });
  }
  m =
    /^no cross-domain reviewer: authors span (.*) and no matrix or fallback reviewer outside those domains exists$/.exec(
      text,
    );
  if (m) {
    return rd(locale, "notPerformed.noReviewerFallback", { names: namesOf(m[1]) });
  }
  m = /^(.*); default cross-domain lead (\S+) reviewed\.(.*)$/.exec(text);
  if (m) {
    const spec = /^ Specialist (\S+) is same-domain \(first stage only\)\.$/.exec(m[3] ?? "")?.[1];
    const why = /^no matrix entry for artifact type '(.*)' x author domain '(.*)'$/.exec(m[1]);
    const why2 = /^matrix reviewer '(.*)' is not cross-domain for authors in (.*) \(counts as first stage only\)$/.exec(
      m[1],
    );
    const cause = why
      ? rd(locale, "notPerformed.fallbackCauseNoMatrix", { artifact: why[1], domain: domain(why[2]) })
      : why2
        ? rd(locale, "notPerformed.fallbackCauseSameDomain", {
            reviewer: why2[1],
            domains: namesOf(why2[2]),
          })
        : rd(locale, "notPerformed.fallbackCauseUnknown");
    const specialist = spec ? rd(locale, "notPerformed.fallbackSpecialist", { specialist: spec }) : "";
    return rd(locale, "notPerformed.fallbackLead", { cause, lead: m[2], specialist });
  }
  m =
    /^(.*): no review domain by explicit matrix exemption; the artifact domain comes from the other authoring agents\.$/.exec(
      text,
    );
  if (m) return rd(locale, "notPerformed.exemption", { artifact: m[1] });
  if (text === "Reviewer chosen by fallback routing, not by a cross-validation matrix entry")
    return rd(locale, "notPerformed.fallbackRouting");
  if (text === "Orchestrator agents excluded from the author-domain check")
    return rd(locale, "notPerformed.orchestratorExcluded");
  if (text === "unspecified") return rd(locale, "notPerformed.unspecified");
  if (text === "AI 2nd cross-domain review was not performed") return rd(locale, "notPerformed.ai2NotPerformed");
  if (text === "Domain of some authoring agents could not be resolved")
    return rd(locale, "notPerformed.authorDomainUnresolved");
  m = /^Excluded from the cross-domain check: (.*)\.$/.exec(text);
  if (m) return rd(locale, "notPerformed.excludedFromCheck", { detail: m[1] });
  return text;
}

/** Origin line of a review stage; never prints "?" or the raw "none" agent. */
export function reviewOriginText(
  s: {
    origin: string;
    performed: boolean;
    reviewer_agent?: string | null;
    reviewer_domain?: string | null;
  },
  locale: Loc = "ko",
): string {
  if (s.origin === "AI 1st") return rd(locale, "origin.ai1");
  const agent = s.reviewer_agent && s.reviewer_agent !== "none" ? s.reviewer_agent : null;
  const domain = reviewDomainLabel(s.reviewer_domain, locale);
  if (!s.performed || (!agent && !domain)) return rd(locale, "origin.ai2NotPerformed");
  const join = rd(locale, "origin.join");
  return [rd(locale, "origin.ai2"), domain ? rd(locale, "origin.domainSuffix", { domain }) : null, agent]
    .filter(Boolean)
    .join(join);
}
/** Korean display text for AI 1st's deterministic templates (lib/review/ai-first.ts). */
export function localizeItem(it: ItemLike, locale: Loc = "ko"): LocalizedItem {
  const { claim, reason } = it;
  let m: RegExpExecArray | null;
  m = /^Stage (S\d+) \((.*)\) completion predicate is satisfied$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.stageComplete.claim", { stage: m[1], name: m[2] }),
      reason: rd(locale, "item.stageComplete.reason"),
      localized: true,
    };
  }
  m = /^Substance of (S\d+) artifacts: (.*)$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.substance.claim", { stage: m[1], name: m[2] }),
      reason: rd(locale, "item.substance.reason"),
      localized: true,
    };
  }
  m = /^Stage (S\d+) \((.*)\) does not apply to this track$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.notApplicable.claim", { stage: m[1], name: m[2] }),
      reason: rd(locale, "item.notApplicable.reason"),
      localized: true,
    };
  }
  m = /^Stage (S\d+) \((.*)\) was not evaluated$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.notEvaluated.claim", { stage: m[1], name: m[2] }),
      reason: rd(locale, "item.notEvaluated.reason"),
      localized: true,
    };
  }
  m = /^Stage (S\d+) \((.*)\) is incomplete$/.exec(claim);
  if (m) {
    // reason = `${blockers.join(" / ") || fallback}${" Missing: a; b."}`
    const miss = /\s*Missing: (.*?)\.?\s*$/s.exec(reason);
    const head = miss ? reason.slice(0, miss.index) : reason;
    const fallback = rd(locale, "item.completionNotSatisfied");
    const blockers =
      head.trim() === "Completion predicate not satisfied."
        ? fallback
        : stripDot(tidyReasonText(withGateNames(head.trim(), locale), locale));
    const missing = miss ? cleanList(miss[1].split(";")) : [];
    const missingClause =
      missing.length > 0 ? rd(locale, "item.incomplete.missingClause", { missing: missing.join("; ") }) : "";
    return {
      claim: rd(locale, "item.incomplete.claim", { stage: m[1], name: m[2] }),
      reason: rd(locale, "item.incomplete.reason", { blockers: blockers || fallback, missing: missingClause }),
      localized: true,
    };
  }
  m = /^Stage (S\d+) \((.*)\) is locked behind an incomplete predecessor$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.locked.claim", { stage: m[1], name: m[2] }),
      reason: rd(locale, "item.locked.reason"),
      localized: true,
    };
  }
  const notReached = /^Stage (S\d+) \((.*)\) has not been reached yet$/.exec(claim);
  if (notReached) {
    return {
      claim: rd(locale, "item.notReached.claim", { stage: notReached[1], name: notReached[2] }),
      reason: rd(locale, "item.notReached.reason"),
      localized: true,
    };
  }
  m = /^The (\S+) gate verdict \(go \/ hold \/ kill\)$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.gateVerdict.claim", { gate: gateDisplayName(m[1], locale) }),
      reason: rd(locale, "item.gateVerdict.reason"),
      localized: true,
    };
  }
  m = /^The acceptance of stage (S\d+) artifact "(.*)"$/.exec(claim);
  if (m) {
    return {
      claim: rd(locale, "item.acceptance.claim", { stage: m[1], artifact: m[2] }),
      reason: rd(locale, "item.acceptance.reason"),
      localized: true,
    };
  }
  if (claim === "Accuracy, sourcing and internal consistency of artifact content") {
    return {
      claim: rd(locale, "item.accuracy.claim"),
      reason: rd(locale, "item.accuracy.reason"),
      localized: true,
    };
  }
  const lc = localizeNotPerformedReason(claim, locale);
  const lr = localizeNotPerformedReason(reason, locale);
  if (lc !== claim || lr !== reason) return { claim: lc, reason: lr, localized: true };
  return { claim, reason: tidyReasonText(withGateNames(reason, locale), locale), localized: false };
}

/**
 * Status line shown after an AI 2nd review request. The reason is rendered in the AI 2nd line
 * ABOVE the buckets, so this message repeats it instead of pointing at a direction.
 */
export function ai2ndStatusMessage(
  stage: { performed: boolean; not_performed_reason: string | null } | null | undefined,
  locale: Loc = "ko",
): string {
  if (!stage || stage.performed) return rd(locale, "status.performed");
  const reason = stage.not_performed_reason
    ? localizeNotPerformedReason(stage.not_performed_reason, locale).trim()
    : "";
  return reason ? rd(locale, "status.notPerformedWithReason", { reason }) : rd(locale, "status.notPerformedEmpty");
}

/** User-facing citation: no stage:S8 style identifiers. */
export function citationLabel(origin: string, reviewerDomain: string | null, ref?: string, locale: Loc = "ko"): string {
  const d = reviewDomainLabel(reviewerDomain, locale);
  const join = rd(locale, "origin.join");
  const who =
    origin === "AI 1st"
      ? rd(locale, "origin.citationAi1")
      : d
        ? [rd(locale, "origin.ai2"), d].join(join)
        : rd(locale, "origin.ai2");
  const m = ref ? /^stage:(S\d+)$/.exec(ref) : null;
  return m ? rd(locale, "origin.stageSuffix", { who, stage: m[1] }) : who;
}

export interface BucketCounts {
  verified: number;
  could_not_verify: number;
  needs_judgement: number;
}
export function bucketCounts(
  stages: ReadonlyArray<Record<BucketKey, readonly unknown[]> & { performed: boolean; origin: string }>,
): BucketCounts {
  const out: BucketCounts = { verified: 0, could_not_verify: 0, needs_judgement: 0 };
  for (const s of stages) {
    if (!(s.performed || s.origin === "AI 1st")) continue;
    for (const k of Object.keys(out) as BucketKey[]) out[k] += s[k].length;
  }
  return out;
}
