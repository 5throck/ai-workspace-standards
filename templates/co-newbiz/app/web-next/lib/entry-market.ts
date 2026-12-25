// ADR-0179 amendment slice B (2026-10-17, design §12.2) — the S2 entry-market
// derivation: a ratio-factor chain over the LINKED S1 market-sizing series.
// `derived(t) = S1_anchor(t) x Πf` — multiplicative ratio factors only, each
// in (0..1], each with a MANDATORY source per step; absolute amounts are
// never accepted (strict key whitelist) and never fabricated. The derived
// value is always COMPUTED at the pinned S1 version's year-1 baseline, never
// stored as an input. Each factor step lowers data confidence
// (non-negotiable #4 — the chain never grades above its weakest step); the
// count is surfaced with the chain. The chain's REACHED scope (the last
// step's region/segment tags when provided) grades exact / partial / none
// against the person-set target scope — advisory per OPEN-1, regions decide,
// never a gate block or grade cap. Validation is strict: an invalid chain is
// a 400 with a reason, never silently dropped.

import { readSizingAnchorTotal } from "./sizing-payload.ts";
import { parseTargetScopeJson, type TargetScope, type TargetScopeValidationContext } from "./target-scope.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";

/** Sane maximum chain length (design §12.3 slice B). */
export const ENTRY_MARKET_MAX_STEPS = 6;
const SOURCE_MAX = 200;
const NOTE_MAX = 300;
const TAG_MAX = 50;

export interface EntryMarketStep {
  /** Chain base: the first step builds on the S1 anchor, every later step on
   *  the previous step (`step:<i-1>`). Enforced strictly on write. */
  base: "s1_anchor" | `step:${number}`;
  /** Multiplicative ratio in (0..1]. Never an absolute amount. */
  factor: number;
  /** Mandatory non-empty provenance per step — a factor without a source is
   *  never stored (never fabricated). */
  source: string;
  /** Mandatory as-of stamp for the source figure. */
  as_of: string;
  note?: string;
  /** Optional scope tags the step's source REACHES — the last step's tags
   *  are the chain's reached scope for the exact/partial/none grading. */
  region_tags?: string[];
  segment_tags?: string[];
  /** Optional country tags (ISO alpha-2) derived from the selected target
   *  scope countries (S2 country-level derivation, design §6.6 (c)). */
  country_tags?: string[];
  /** Stored market geography snapshot of the linked version (additive read
   *  field; set server-side from entry_market_step.market_geography). */
  market_geography?: "domestic" | "global" | null;
  /** Display-only provenance marker (AI-recommendation addition): the step
   *  came from the draft endpoint. Never affects the math — a person edits,
   *  re-sources and confirms each step; the save stays the audited person
   *  write. */
  origin?: "ai_suggested";
}

export interface EntryMarketDerivation {
  steps: EntryMarketStep[];
  set_by: string;
  set_at: string;
}

export class EntryMarketValidationError extends Error {}

const isNonEmptyStr = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;

const isTagArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((t) => isNonEmptyStr(t, TAG_MAX));

function normalizeStep(raw: unknown, index: number): EntryMarketStep {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new EntryMarketValidationError(`steps[${index}] must be an object.`);
  }
  const s = raw as Record<string, unknown>;
  // Strict key whitelist (design §12.2): absolute amounts have NO accepted
  // field at any step — an unknown key (e.g. amount_krw_m) is a 400, so an
  // absolute figure can never sneak into the chain.
  const ALLOWED = new Set([
    "base",
    "factor",
    "source",
    "as_of",
    "note",
    "region_tags",
    "segment_tags",
    "country_tags",
    "origin",
    "market_geography",
  ]);
  for (const k of Object.keys(s)) {
    if (!ALLOWED.has(k))
      throw new EntryMarketValidationError(
        `steps[${index}]: field "${k}" is not allowed — multiplicative factors do not take absolute values.`,
      );
  }
  const expectedBase = index === 0 ? "s1_anchor" : `step:${index - 1}`;
  if (s.base !== expectedBase) {
    throw new EntryMarketValidationError(
      `steps[${index}].base must be "${expectedBase}" (the chain stacks on the previous step in order).`,
    );
  }
  if (typeof s.factor !== "number" || !Number.isFinite(s.factor) || s.factor <= 0 || s.factor > 1) {
    throw new EntryMarketValidationError(`steps[${index}].factor must be a multiplier in the (0, 1] range.`);
  }
  if (!isNonEmptyStr(s.source, SOURCE_MAX)) {
    throw new EntryMarketValidationError(
      `steps[${index}].source must be a non-empty string of at most ${SOURCE_MAX} characters (source required).`,
    );
  }
  if (!isNonEmptyStr(s.as_of, 32)) {
    throw new EntryMarketValidationError(`steps[${index}].as_of must be a non-empty as-of date.`);
  }
  const step: EntryMarketStep = {
    base: expectedBase as EntryMarketStep["base"],
    factor: s.factor,
    source: s.source.trim(),
    as_of: s.as_of.trim(),
  };
  if (
    s.market_geography !== undefined &&
    s.market_geography !== null &&
    s.market_geography !== "domestic" &&
    s.market_geography !== "global"
  ) {
    throw new EntryMarketValidationError(`steps[${index}].market_geography allows only "domestic" or "global".`);
  }
  if (s.origin !== undefined && s.origin !== "ai_suggested") {
    throw new EntryMarketValidationError(`steps[${index}].origin allows only "ai_suggested".`);
  }
  if (s.origin === "ai_suggested") step.origin = "ai_suggested";
  if (s.note !== undefined) {
    if (!isNonEmptyStr(s.note, NOTE_MAX))
      throw new EntryMarketValidationError(`steps[${index}].note must be at most ${NOTE_MAX} characters.`);
    step.note = s.note.trim();
  }
  if (s.region_tags !== undefined) {
    if (!isTagArray(s.region_tags))
      throw new EntryMarketValidationError(`steps[${index}].region_tags must be an array of non-empty strings.`);
    step.region_tags = [...new Set(s.region_tags.map((t) => t.trim()))];
  }
  if (s.segment_tags !== undefined) {
    if (!isTagArray(s.segment_tags))
      throw new EntryMarketValidationError(`steps[${index}].segment_tags must be an array of non-empty strings.`);
    step.segment_tags = [...new Set(s.segment_tags.map((t) => t.trim()))];
  }
  if (s.country_tags !== undefined) {
    if (!isTagArray(s.country_tags))
      throw new EntryMarketValidationError(`steps[${index}].country_tags must be an array of non-empty strings.`);
    const tags = [...new Set(s.country_tags.map((t) => t.trim()))];
    if (tags.some((t) => !/^[A-Z]{2}$/.test(t))) {
      throw new EntryMarketValidationError(`steps[${index}].country_tags must be uppercase ISO 3166-1 alpha-2 codes.`);
    }
    step.country_tags = tags;
  }
  return step;
}

/** Validate + normalize a PUT body (before set_by/set_at are stamped).
 *  Throws EntryMarketValidationError with a Korean message on any deviation —
 *  callers must surface it as a 400, never as a silent drop. */
export function normalizeEntryMarketDerivationInput(body: unknown): { steps: EntryMarketStep[] } {
  if (typeof body !== "object" || body === null) throw new EntryMarketValidationError("The body must be an object.");
  const o = body as Record<string, unknown>;
  if (!Array.isArray(o.steps) || o.steps.length === 0) {
    throw new EntryMarketValidationError("steps must be an array with at least one step (pass steps: null to clear).");
  }
  if (o.steps.length > ENTRY_MARKET_MAX_STEPS) {
    throw new EntryMarketValidationError(`steps allows at most ${ENTRY_MARKET_MAX_STEPS} steps.`);
  }
  return { steps: o.steps.map((s, i) => normalizeStep(s, i)) };
}

/** Parse + validate the raw JSON text of entry_market_derivation_json.
 *  Strict: throws on any deviation (the CHECK constraint should keep invalid
 *  JSON out, but hand-written rows must fail loudly on a strict read). */
export function parseEntryMarketDerivationJson(raw: string | null | undefined): EntryMarketDerivation | null {
  if (raw == null || raw === "") return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new EntryMarketValidationError("entry_market_derivation_json is not valid JSON.");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new EntryMarketValidationError("The entry market derivation must be an object.");
  }
  const o = data as Record<string, unknown>;
  if (!Array.isArray(o.steps) || o.steps.length === 0 || o.steps.length > ENTRY_MARKET_MAX_STEPS) {
    throw new EntryMarketValidationError(`steps must have 1..${ENTRY_MARKET_MAX_STEPS} steps.`);
  }
  if (
    typeof o.set_by !== "string" ||
    o.set_by.trim() === "" ||
    typeof o.set_at !== "string" ||
    o.set_at.trim() === ""
  ) {
    throw new EntryMarketValidationError("Both set_by and set_at are required strings.");
  }
  return { steps: o.steps.map((s, i) => normalizeStep(s, i)), set_by: o.set_by, set_at: o.set_at };
}

/** Tolerant target-scope read (untrusted column): null on any deviation,
 *  never a throw — mirrors the generator's defensive parse. */
export function parseTargetScopeJsonSafe(
  raw: string | null | undefined,
  ctx: TargetScopeValidationContext = {},
): TargetScope | null {
  try {
    return parseTargetScopeJson(raw, ctx);
  } catch {
    return null;
  }
}

/** The year-1 S1 anchor value from a market_sizing_version payload —
 *  delegated to the shared shape-compatible reader (ADR-0180 slice 1: the
 *  pipeline writes matrix.anchor.total; legacy top-level also accepted).
 *  Returns null when absent or unparsable, never a throw. */
export function readS1AnchorYear1(payload: string | null | undefined): number | null {
  return readSizingAnchorTotal(payload);
}

export interface EntryMarketChainStepResult {
  base: EntryMarketStep["base"];
  factor: number;
  input: number;
  result: number;
}

export interface EntryMarketComputed {
  anchor_value_krw_m: number;
  factor_product: number;
  entry_market_krw_m: number;
  steps: EntryMarketChainStepResult[];
}

/** Compute the derived entry-market value (always COMPUTED, never stored):
 *  the S1 year-1 anchor composed with the ordered factors. */
export function computeEntryMarketChain(anchorValue: number, steps: readonly EntryMarketStep[]): EntryMarketComputed {
  const out: EntryMarketChainStepResult[] = [];
  let cur = anchorValue;
  let product = 1;
  for (const s of steps) {
    const result = cur * s.factor;
    out.push({ base: s.base, factor: s.factor, input: cur, result });
    cur = result;
    product *= s.factor;
  }
  return { anchor_value_krw_m: anchorValue, factor_product: product, entry_market_krw_m: cur, steps: out };
}

/** Stable derivation hash over the canonical ordered chain (FNV-1a, the same
 *  family as the generator's scenarioSeed) — provenance in the run note. */
export function derivationHash(steps: readonly EntryMarketStep[]): string {
  let h = 0x811c9dc5;
  for (const i of canonicalStepKey(steps)) {
    h ^= i.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16);
}

function canonicalStepKey(steps: readonly EntryMarketStep[]): string {
  return JSON.stringify(
    steps.map((s) => ({
      b: s.base,
      f: s.factor,
      s: s.source,
      a: s.as_of,
      n: s.note ?? null,
      r: s.region_tags ?? null,
      g: s.segment_tags ?? null,
      o: s.origin ?? null,
      ...(s.country_tags && s.country_tags.length > 0 ? { c: s.country_tags } : {}),
    })),
  );
}

/** The chain's REACHED scope: the LAST step's region/segment tags when
 *  provided, null (→ honest `unknown`) otherwise. */
export function reachedScopeOf(
  steps: readonly EntryMarketStep[],
): { regions: string[]; segments: string[]; countries?: string[] } | null {
  const last = steps[steps.length - 1];
  const hasRegions = last?.region_tags && last.region_tags.length > 0;
  const hasCountries = last?.country_tags && last.country_tags.length > 0;
  if (!hasRegions && !hasCountries) return null;
  const out: { regions: string[]; segments: string[]; countries?: string[] } = {
    regions: last?.region_tags ?? [],
    segments: last?.segment_tags ?? [],
  };
  if (hasCountries) out.countries = last?.country_tags;
  return out;
}

export type EntryMarketScopeStatus = "exact" | "partial" | "none" | "unknown";

export interface EntryMarketScopeVerdict {
  status: EntryMarketScopeStatus;
  reason: string;
}

/** Advisory grading (OPEN-1) of the chain's REACHED scope against the
 *  person-set target scope. Regions decide: exact = target regions a subset
 *  of the reached regions; partial = overlapping but not covering; none =
 *  disjoint. Never a gate block — confidence-lowering evidence only. */
function entryMarketText(
  locale: string | null | undefined,
  suffix: string,
  params: Record<string, string | number | boolean> = {},
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  return translateProseRef(prose(`payload.s2.entry_market.${suffix}`, params), loc);
}

export function compareReachedScope(
  reached: { regions: readonly string[]; countries?: readonly string[] } | null,
  targetScope: TargetScope | null,
  locale?: string | null,
): EntryMarketScopeVerdict {
  if (!targetScope) return { status: "unknown", reason: entryMarketText(locale, "scope.unknown_unset") };
  if (!reached) return { status: "unknown", reason: entryMarketText(locale, "scope.unknown_no_reach") };
  const reachedSet = new Set(reached.regions);
  const target = targetScope.regions;
  const targetCountries = targetScope.countries ?? [];
  const reachedCountries = reached.countries ?? [];
  const countryCheckActive = targetCountries.length > 0 && reachedCountries.length > 0;
  const countrySet = new Set(reachedCountries);
  const countriesExact = !countryCheckActive || targetCountries.every((c) => countrySet.has(c));
  const countriesPartial = countryCheckActive && targetCountries.some((c) => countrySet.has(c));
  const regionsExact = target.length === 0 ? true : target.every((r) => reachedSet.has(r));
  const regionsPartial = target.length > 0 && target.some((r) => reachedSet.has(r));
  if (regionsExact && countriesExact) {
    return {
      status: "exact",
      reason: entryMarketText(locale, "scope.exact", {
        target: [...target, ...targetCountries].join(", "),
        reached: [...reached.regions, ...reachedCountries].join(", "),
      }),
    };
  }
  if (regionsPartial || countriesPartial) {
    return {
      status: "partial",
      reason: entryMarketText(locale, "scope.partial", {
        target: [...target, ...targetCountries].join(", "),
        reached: [...reached.regions, ...reachedCountries].join(", "),
      }),
    };
  }
  return {
    status: "none",
    reason: entryMarketText(locale, "scope.none", {
      target: [...target, ...targetCountries].join(", "),
      reached: [...reached.regions, ...reachedCountries].join(", "),
    }),
  };
}

export const ENTRY_MARKET_CONFIDENCE_NOTE =
  "각 배율 단계는 데이터 신뢰도를 하향합니다 — 사슬은 가장 약한 단계보다 높게 평가될 수 없습니다 (ADR-0179 수정안, 불변 경계 #4). 출처 없는 인자는 저장되지 않으며, 지역 인자의 출처는 2022년 이후 지역 정의 차이(M49 기준 러시아는 동유럽)를 명시해야 합니다.";

/** Region-source-definition caveat (design §12.2): shown with any step whose
 *  source is a region-level figure. */
export const REGION_DEFINITION_CAVEAT =
  "출처기관마다 지역 정의가 다릅니다 (2022년 이후 '유럽'에 러시아 포함 여부 등; UN M49는 러시아를 동유럽으로 분류) — 지역 인자의 출처는 자신의 지역 정의를 명시해야 합니다.";

/** Advisory scope comparison note (OPEN-1): segments are never compared. */
export const ENTRY_MARKET_SCOPE_NOTE =
  "참고 정보이며 승인 조건이 아닙니다 — 세그먼트는 비교하지 않고 지역으로만 판정하며(OPEN-1 자문), 미해결 상태는 데이터 신뢰도 하향 근거로 기록됩니다 (불변 경계 #4).";

export function entryMarketConfidenceNote(locale?: string | null): string {
  return entryMarketText(locale, "confidence_note");
}
export function regionDefinitionCaveat(locale?: string | null): string {
  return entryMarketText(locale, "region_caveat");
}
export function entryMarketScopeNote(locale?: string | null): string {
  return entryMarketText(locale, "scope_note");
}

export function confidenceLoweringCount(steps: readonly EntryMarketStep[]): number {
  return steps.length;
}

/** Consumption read-model — moved to db/repositories/entry-market.repository.ts
 *  (ADR-0181 slice 1: the person-set inputs live in FK tables; the DB-facing
 *  resolver belongs to the repository layer. This module stays pure.) */

/** Run-note fragment — appended ONLY when a derived entry-market actually
 *  replaced the anchor, so every other note stays byte-identical. */
export function entryMarketNoteFragment(
  entryMarket: { steps: number; hash: string; scope_status: EntryMarketScopeStatus } | null | undefined,
): string {
  if (!entryMarket) return "";
  const scope = entryMarket.scope_status === "unknown" ? "" : `; entry_market_scope=${entryMarket.scope_status}`;
  return `; entry_market=derived; entry_market_steps=${entryMarket.steps}; entry_market_hash=${entryMarket.hash}${scope}`;
}
