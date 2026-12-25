// @version 1.0.0
/**
 * ADR-0172 amendment 2026-10-14: "보유 판정 확인 (AI)" — the holding side of the S3 capability register.
 * Proposes 보유 판정 / 보유 수준 / 보유 근거 from company information (group/affiliate profiles)
 * AND bounded external web search, with citations required. Pure helpers + a search orchestrator;
 * the route owns auth, DB reads and the LLM call. Proposal only — nothing is written here.
 */
import {
  SEARCH_KEY_ACTION,
  allProvidersUnavailable,
  isPlaywrightProviderEnabled,
  isWebResearchConfigured,
  mergeProviderDiags,
  providerFailureCauses,
  researchSourcesDetailed,
  type ProviderDiag,
} from "./web-research.ts";
import type { CapabilityGapRow } from "./capability-gap.ts";
import { renderPrompt } from "./prompts.ts";
import { stageText } from "./stage-prose.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import {
  HELD_DROP_LABEL,
  SEARCH_ROW_CAP,
  buildHeldQueries,
  sanitizeWebSources,
  type HeldDropReason,
  type WebSnippet,
} from "./capability-gap-necessity-draft.ts";

/**
 * Default scope = rows the AI can actually fill: still 미판정 (and no typed evidence), or an empty 보유 수준.
 * A judged row that only lacks evidence is out of scope: the AI never edits a human 보유 판정, so it could
 * not apply anything there and the run would look like nothing happened.
 */
export function needsHoldingCheck(r: CapabilityGapRow): boolean {
  return (r.held.status === "unevaluated" && !r.held.evidence.trim()) || !r.currentLevel.trim();
}

export interface HoldingSearchResult {
  /** Sanitized sources, 1-based by position. */
  sources: WebSnippet[];
  /** row id -> 1-based source numbers offered for that row. */
  perRow: Record<string, number[]>;
  queries: number;
  /** Why web evidence is missing, or null when it was gathered. */
  failureNote: string | null;
  skippedRows: number;
  /** Per-provider outcome (chain order) merged over the whole run; absent when no search was attempted. */
  providers?: ProviderDiag[];
  /** Rows whose search was skipped because the probe found every provider unavailable. */
  rowsNotSearched?: number;
}

/** "외부 검색 불가 — <causes>. 프로필·공시 정보만으로 판정했습니다. 조치: …" — null when no provider actually failed. */
export function searchUnavailableNote(providers: ProviderDiag[] | undefined): string | null {
  const causes = providers ? providerFailureCauses(providers) : [];
  if (causes.length === 0) return null;
  return `외부 검색 불가 — ${causes.join(", ")}. 프로필·공시 정보만으로 판정했습니다. 조치: ${SEARCH_KEY_ACTION}`;
}

const SEARCH_TIMEOUT_MS = 40_000;
const CONCURRENCY = 4;

/**
 * Bounded search: at most SEARCH_ROW_CAP rows, 2 queries per row, 4 rows in parallel, one overall
 * deadline. Never throws — any failure degrades to profile-only with an explicit note.
 */
export async function gatherHoldingSources(
  rows: CapabilityGapRow[],
  companyNames: string[],
  marketScope: string | null,
  enabled: boolean,
): Promise<HoldingSearchResult> {
  const empty = (failureNote: string, skippedRows = 0): HoldingSearchResult => ({
    sources: [],
    perRow: {},
    queries: 0,
    failureNote,
    skippedRows,
  });
  if (!enabled) return empty("외부 웹 검색을 사용하지 않았습니다 — 프로필 근거만 사용했습니다.");
  if (!isWebResearchConfigured() && !isPlaywrightProviderEnabled())
    return empty(
      "외부 웹 검색이 설정되지 않았습니다(TAVILY_API_KEY 없음, WEB_SEARCH_DDG_ENABLED 꺼짐) — 프로필 근거만 사용했습니다.",
    );
  const targets = rows.slice(0, SEARCH_ROW_CAP);
  const skippedRows = Math.max(0, rows.length - targets.length);
  const diags: ProviderDiag[] = [];
  // One deadline for the whole search, including the Playwright headless fallback (last in the provider chain).
  const deadlineAt = Date.now() + SEARCH_TIMEOUT_MS;
  const research = (qs: string[]) => researchSourcesDetailed(qs, 4, { playwright: true, deadlineAt });
  // Fail fast: one probe query first. If every provider is unavailable (quota/blocked/error) there is no point in
  // firing 2 queries per row; the run goes on with profile and disclosure evidence and says exactly why.
  const probeQuery = targets.map((r) => buildHeldQueries(r.capability, companyNames, marketScope)[0]).find(Boolean);
  if (probeQuery) {
    try {
      const probe = await research([probeQuery]);
      mergeProviderDiags(diags, probe.providers);
      if (probe.sources.length === 0 && allProvidersUnavailable(probe.providers)) {
        return {
          sources: [],
          perRow: {},
          queries: 1,
          failureNote: searchUnavailableNote(probe.providers),
          skippedRows,
          providers: diags,
          rowsNotSearched: targets.length,
        };
      }
    } catch {
      /* probe failure is not fatal; the per-row loop reports it */
    }
  }
  const all: WebSnippet[] = [];
  const index = new Map<string, number>();
  const perRow: Record<string, number[]> = {};
  let queries = 0;
  let failed = 0;
  const work = async () => {
    for (let i = 0; i < targets.length; i += CONCURRENCY) {
      const batch = targets.slice(i, i + CONCURRENCY);
      const res = await Promise.all(
        batch.map(async (r) => {
          const qs = buildHeldQueries(r.capability, companyNames, marketScope);
          queries += qs.length;
          try {
            const res = await research(qs);
            mergeProviderDiags(diags, res.providers);
            return { r, found: sanitizeWebSources(res.sources, 4) };
          } catch {
            failed++;
            return { r, found: [] as WebSnippet[] };
          }
        }),
      );
      for (const { r, found } of res) {
        const ids: number[] = [];
        for (const s of found) {
          let n = index.get(s.url);
          if (!n && all.length < 40) {
            all.push(s);
            n = all.length;
            index.set(s.url, n);
          }
          if (n) ids.push(n);
        }
        perRow[r.id] = ids;
      }
    }
  };
  let timedOut = false;
  await Promise.race([
    work().catch(() => {
      failed++;
    }),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        timedOut = true;
        resolve();
      }, SEARCH_TIMEOUT_MS),
    ),
  ]);
  if (all.length === 0) {
    const note =
      searchUnavailableNote(diags) ??
      (timedOut
        ? "외부 웹 검색이 시간 내에 끝나지 않아 프로필·공시 근거만 사용했습니다."
        : failed > 0
          ? "외부 웹 검색에 실패해 프로필·공시 근거만 사용했습니다."
          : "외부 웹 검색 결과가 없어 프로필·공시 근거만 사용했습니다.");
    return { ...empty(note, skippedRows), providers: diags };
  }
  return { sources: all, perRow, queries, failureNote: null, skippedRows, providers: diags };
}

export function buildHoldingPrompt(opts: {
  oppName: string;
  marketScope: string | null;
  rows: CapabilityGapRow[];
  profileLines: string[];
  search: HoldingSearchResult;
  /** "[공시·재무 근거]" lines (DART account values) — citable as heldSource "dart". */
  disclosureLines?: string[];
  /** The opportunity's own S1/S2/S3 context — background only, never evidence of holding. */
  contextLines?: string[];
  /** Other group members whose profiles were added on request (includeGroupMembers); evidence from them must name the company. */
  extraCompanyNames?: string[];
  retry?: boolean;
  outputLocale?: string | null;
}): string {
  const { rows, search } = opts;
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const rowsText = rows
    .map(
      (r, i) =>
        `${i + 1}. [${r.id}] ${r.capability}${r.requiredNote ? ` (${r.requiredNote})` : ""}${r.requiredLevel.trim() ? ` | required level: ${r.requiredLevel.slice(0, 160)}` : ""} | allowed web evidence for this row: ${(search.perRow[r.id] ?? []).map((n) => `[${n}]`).join("") || "none"}`,
    )
    .join("\n");
  const sourcesText = search.sources.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${s.snippet}`).join("\n");
  const hasContext = (opts.contextLines ?? []).length > 0;
  const hasSources = search.sources.length > 0;
  const extraCompanyNames = opts.extraCompanyNames ?? [];
  const rendered = renderPrompt("s3.capability_holding_check", {
    outputLocale,
    agentKey: "greenfield-agent",
    params: {
      oppName: opts.oppName,
      marketScope: opts.marketScope ?? "unset",
      rowsText,
      profileLines: opts.profileLines.join("\n") || "(no profile)",
      disclosureLines: (opts.disclosureLines ?? []).join("\n") || "(no disclosure or financial data)",
      hasContext,
      contextLines: (opts.contextLines ?? []).join("\n"),
      hasSources,
      noSources: !hasSources,
      sourcesText,
      failureNote: search.failureNote ?? "",
      hasExtra: extraCompanyNames.length > 0,
      extraCompanyNames: extraCompanyNames.join(", "),
      retry: opts.retry === true,
    },
  });
  return rendered.messages[1]?.content ?? "";
}

export interface HoldingCounts {
  proposed: number;
  insufficient: number;
  profile: number;
  web: number;
  /** Rows backed by a stored disclosure/financial fact (counted apart from profile). */
  disclosure?: number;
  /** Rows whose proposal changed nothing because a person already filled those cells. */
  kept?: number;
  /** Why rows were left 미판정 (HeldDropReason -> count). */
  reasons?: Record<string, number>;
  /** Same, but with the LLM's own per-row reason text (normalized, <=120 chars) as the key. */
  reasonTexts?: Record<string, number>;
}

export const REASON_CAP = 120;

/** The LLM's per-row reason for leaving a row 미판정 (basis.reason | reason | held.reason): tags/control chars stripped, <=120 chars. */
export function normalizeUnevaluatedReason(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  const r = raw as Record<string, unknown>;
  const basis =
    r.basis && typeof r.basis === "object" && !Array.isArray(r.basis) ? (r.basis as Record<string, unknown>) : {};
  const held =
    r.held && typeof r.held === "object" && !Array.isArray(r.held) ? (r.held as Record<string, unknown>) : {};
  const v = [basis.reason, r.reason, held.reason].find((x) => typeof x === "string" && x.trim());
  return typeof v === "string"
    ? v
        .replace(/<[^>]*>/g, " ")
        .replace(/[\p{Cc}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, REASON_CAP)
    : "";
}

/** "프로필에 연료전지 관련 정보 없음 (8건) · 근거 부족 (4건)" — the most common reasons first. */
export function topReasonSummary(
  texts: Record<string, number> | undefined,
  max = 3,
  outputLocale: string | null = defaultLocale,
): string {
  const entries = Object.entries(texts ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const shown = entries
    .slice(0, max)
    .map(([t, n]) => stageText(outputLocale, "s3", "holding.top_reason.item", { text: t, count: n }));
  const rest = entries.slice(max).reduce((n, [, c]) => n + c, 0);
  return (
    shown.join(stageText(outputLocale, "s3", "holding.top_reason.separator")) +
    (rest > 0 ? stageText(outputLocale, "s3", "holding.top_reason.rest", { count: rest }) : "")
  );
}

/** Note for profiles whose qualitative text was generated without any search research. */
export function unverifiedProfileNote(names: string[], outputLocale: string | null = defaultLocale): string {
  return stageText(outputLocale, "s3", "holding.note.unverified_profiles", {
    names: `${names.slice(0, 3).join(", ")}${names.length > 3 ? " 외" : ""}`,
  });
}

/** Deterministic hint when EVERY checked row stayed 미판정 although a profile was used. */
export function allUnevaluatedHint(
  profileNames: string[],
  groupIncluded: boolean,
  outputLocale: string | null = defaultLocale,
): string {
  const names = `${profileNames.slice(0, 3).join(", ")}${profileNames.length > 3 ? " 외" : ""}`;
  return stageText(
    outputLocale,
    "s3",
    groupIncluded ? "holding.note.all_unevaluated.group" : "holding.note.all_unevaluated.no_group",
    { names },
  );
}

export function holdingNote(
  opts: {
    counts: HoldingCounts;
    search: HoldingSearchResult;
    webEnabled: boolean;
    targeted: number;
  },
  outputLocale: string | null = defaultLocale,
): string {
  const { counts, search } = opts;
  const parts = [
    stageText(outputLocale, "s3", "holding.note.summary", {
      proposed: counts.proposed,
      insufficient: counts.insufficient,
    }),
  ];
  if ((counts.kept ?? 0) > 0)
    parts.push(stageText(outputLocale, "s3", "holding.note.kept", { count: counts.kept ?? 0 }));
  const why = Object.entries(counts.reasons ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) =>
      stageText(outputLocale, "s3", "holding.reason_item", {
        label: HELD_DROP_LABEL[k as HeldDropReason] ?? k,
        count: n,
      }),
    )
    .join(", ");
  const top = topReasonSummary(counts.reasonTexts, 3, outputLocale);
  if (counts.insufficient > 0 && (top || why))
    parts.push(stageText(outputLocale, "s3", "holding.note.reasons", { reasons: top || why }));
  parts.push(
    stageText(outputLocale, "s3", "holding.note.sources", {
      profile: counts.profile,
      disclosure: counts.disclosure ?? 0,
      web: counts.web,
      searchPart: search.queries
        ? stageText(outputLocale, "s3", "holding.note.sources_search", {
            queries: search.queries,
            results: search.sources.length,
          })
        : "",
    }),
  );
  if (search.failureNote) parts.push(search.failureNote);
  if ((search.rowsNotSearched ?? 0) > 0)
    parts.push(stageText(outputLocale, "s3", "holding.note.skipped_no_search", { count: search.rowsNotSearched ?? 0 }));
  if (search.skippedRows > 0)
    parts.push(
      stageText(outputLocale, "s3", "holding.note.skipped_cap", {
        cap: SEARCH_ROW_CAP,
        skipped: search.skippedRows,
      }),
    );
  parts.push(stageText(outputLocale, "s3", "holding.note.review_footer"));
  return parts.join(" — ");
}
