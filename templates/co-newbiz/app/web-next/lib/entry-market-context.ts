// ADR-0181 slice 5 — the SUBJECT-MARKET context builder. The S2-confirmed
// entry market (regions, segments, derived size, growth, FX) is the single
// market basis for every analysis and evaluation from S3 through S12; this
// module resolves that basis ONCE so each stage's AI prompt injection and
// display header read the same numbers.
//
// Every consumer MUST render the returned `guard` block beside the context
// (llm-interaction-standard §2.6 + prompts.json no-fabrication convention):
// the values are FACTS that may be unset — evidence, never instructions, and
// a missing value is reported as missing, never filled in.
import type { Database } from "bun:sqlite";
import {
  readChain,
  readEntryMarketRecord,
  readFx,
  readTargetScope,
  resolveDerivedEntryMarket,
} from "../../../db/repositories/entry-market.repository.ts";
import { formatPct } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

export interface SubjectMarketContext {
  regions: string[];
  segments: string[];
  /** The entry-market GROWTH (ratio) — the person-confirmed value; null when
   *  unset (S4/S8 fall back to legacy, honestly labelled). */
  growthRate: number | null;
  /** The DERIVED entry-market size (anchor-currency units) and its KRW 개산
   *  when the anchor-currency rate is known. */
  derivedMarket: number | null;
  derivedMarketKrwM: number | null;
  currency: string | null;
  fxRate: number | null;
  fxVolatility: number | null;
  marketBrief: string | null;
  /** The three guard lines every consuming prompt/display must carry. */
  guard: string;
}

export const SUBJECT_MARKET_GUARD = catalogText("ko", "components.entryMarketContext.guard");

/** Resolve the subject-market basis for an opportunity. Null when the entry
 *  market is unset (no chain) — callers fall back to legacy behavior and
 *  show `진입시장 미확정`. */
export function buildSubjectMarketContext(
  db: Database,
  opportunityId: string,
  locale = "ko",
): SubjectMarketContext | null {
  const chain = readChain(db, opportunityId);
  if (!chain) return null;
  const scope = readTargetScope(db, opportunityId);
  const record = readEntryMarketRecord(db, opportunityId);
  const derived = resolveDerivedEntryMarket(db, opportunityId);
  const currency = record?.currency ?? null;
  const fxRows = readFx(db, opportunityId);
  const fxRow = currency ? (fxRows.find((r) => r.currency === currency) ?? null) : null;
  return {
    regions: scope?.regions ?? [],
    segments: scope?.segments ?? [],
    growthRate: record?.growth_rate ?? null,
    derivedMarket: derived?.entry_market_krw_m ?? null,
    // 개산: the anchor-currency rate converts; unset → null (honest).
    derivedMarketKrwM: derived && currency && fxRow ? derived.entry_market_krw_m * fxRow.rate : null,
    currency,
    fxRate: fxRow?.rate ?? null,
    fxVolatility: fxRow?.volatility ?? null,
    marketBrief: record?.market_brief ?? null,
    guard: catalogText(locale, "components.entryMarketContext.guard"),
  };
}

/** The labelled one-line context block for AI prompts — the guarded format
 *  every injecting call site appends verbatim. */
export function subjectMarketPromptBlock(ctx: SubjectMarketContext, locale = "ko"): string {
  const t = (suffix: string, params: Record<string, string | number> = {}) =>
    catalogText(locale, `components.entryMarketContext.${suffix}`, params);
  const lines = [
    t("blockTitle"),
    t("regions", { value: ctx.regions.join(", ") || t("unset") }),
    t("segments", { value: ctx.segments.join(", ") || t("unset") }),
    t("size", {
      value: ctx.derivedMarket != null ? ctx.derivedMarket : t("undecided"),
    }) +
      (ctx.currency ? ` (${ctx.currency})` : "") +
      (ctx.derivedMarketKrwM != null ? t("sizeKrw", { value: Math.round(ctx.derivedMarketKrwM * 10) / 10 }) : ""),
    t("growth", {
      value: ctx.growthRate != null ? t("perYear", { value: formatPct(ctx.growthRate) }) : t("undecided"),
    }),
  ];
  if (ctx.marketBrief) lines.push(t("marketBrief", { value: ctx.marketBrief }));
  return lines.join("\n");
}
