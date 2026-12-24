// 경쟁 포지셔닝 공시·리서치 원문 대조 — S3 그룹/계열사 파이프라인의 단계 5.
// 웹 리서치 발췌만으로 LLM 추정한 경쟁 주장을 DART 사업보고서 원문 텍스트와
// 경쟁사별 추가 웹 리서치로 대조해 주장별 판정을 붙인다. 판정은 참고용이며
// 추정 텍스트를 자동 재작성하지 않는다 — 최종 판정은 분석가 (ADR-0093: 판정은 사람).
import crosscheckData from "./company-profile-crosscheck.data.json";
import { completeOrFallback } from "./llm.ts";
import { isDartConfigured, searchDisclosures, selectBusinessReport, fetchDisclosureText } from "./dart-client.ts";
import { isWebResearchConfigured, tavilySearch, type WebSource } from "./web-research.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageProse, stageText } from "./stage-prose.ts";
import { catalogText } from "./localization/prose.ts";

export type CrossCheckStatus = "cross_checked" | "dart_unavailable" | "research_only";
export type ClaimVerdict = "confirmed" | "directional" | "contradicted" | "unverified";
export type CrossCheckSource = "dart" | "research" | "dart+research";

export interface CrossCheckClaim {
  /** 주장 원문 — 경쟁사 항목은 "경쟁사 {name}: ..." 접두사로 UI 행과 매칭된다. */
  claim: string;
  verdict: ClaimVerdict;
  source: CrossCheckSource;
  evidence: string;
  url?: string;
}

export interface CompetitiveCrossCheck {
  status: CrossCheckStatus;
  checkedAt: string;
  dartReport?: { rceptNo: string; reportNm: string; rceptDt: string; reportUrl: string } | null;
  claims: CrossCheckClaim[];
  note?: string;
}

/** 판정 4단 → 검증 원장 3단 (파이프라인 LedgerStatus와 동일 유니언). 상충은 자동 판정 없이 분석가 판단으로 넘긴다. */
export function mapVerdictToLedger(
  verdict: ClaimVerdict | undefined,
): "confirmed" | "could_not_verify" | "needs_judgement" {
  if (verdict === "confirmed") return "confirmed";
  if (verdict === "unverified") return "could_not_verify";
  return "needs_judgement";
}

/** 경쟁 포지셔닝 산출물을 대조 주장 목록으로 — 경쟁사 1건씩 + 포지셔닝 서술 1건. */
export function buildClaims(
  competitive: {
    competitors: Array<{ name: string; note: string }>;
    positioning: string;
  },
  locale = "ko",
): string[] {
  const claims = competitive.competitors.slice(0, 6).map((c) =>
    catalogText(locale, "components.companyProfileCrosscheck.claim.competitor", {
      name: c.name,
      note: c.note || catalogText(locale, "components.companyProfileCrosscheck.noRelation"),
    }),
  );
  if (competitive.positioning.trim())
    claims.push(
      catalogText(locale, "components.companyProfileCrosscheck.claim.positioning", {
        positioning: competitive.positioning.trim(),
      }),
    );
  return claims;
}

/* ── 공시 원문 컨텍스트 추출 (결정론) ──
 * 사업보고서 원문은 최대 500k자 — 통째로 LLM에 넣을 수 없다. 경쟁·제품·매출
 * 관련 키워드 히트 주변 창만 추출해 컨텍스트를 구성한다. */
const CONTEXT_KEYWORDS = crosscheckData.contextKeywords;
const CONTEXT_WINDOW = 4000;
const CONTEXT_MAX_WINDOWS = 6;

export function extractDisclosureContext(text: string, opts: { window?: number; maxWindows?: number } = {}): string {
  const window = opts.window ?? CONTEXT_WINDOW;
  const maxWindows = opts.maxWindows ?? CONTEXT_MAX_WINDOWS;
  if (!text) return "";
  const candidates: Array<{ start: number; end: number }> = [];
  outer: for (const kw of CONTEXT_KEYWORDS) {
    let idx = text.indexOf(kw);
    while (idx !== -1) {
      const start = Math.max(0, idx - Math.floor(window / 2));
      candidates.push({ start, end: Math.min(text.length, start + window) });
      if (candidates.length >= maxWindows * 3) break outer;
      idx = text.indexOf(kw, idx + kw.length);
    }
  }
  // 키워드 미히트 — 목차·사업 개요가 앞부분에 있으므로 앞 2창을 폴백으로 쓴다.
  if (candidates.length === 0) return text.slice(0, window * 2);
  // 겹치는 창 병합 후 상한까지 절단
  candidates.sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const w of candidates) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
    if (merged.length >= maxWindows) break;
  }
  return merged
    .slice(0, maxWindows)
    .map((w) => text.slice(w.start, w.end).trim())
    .join("\n…\n")
    .slice(0, window * maxWindows);
}

/* ── 주장별 판정 메타 — S1 검증·한계 탭의 칩 규약(status-*)을 따른다 ── */
export const CROSSCHECK_VERDICT_META: Record<ClaimVerdict, { label: string; chip: string }> = {
  confirmed: {
    label: catalogText("ko", "components.companyProfileCrosscheck.verdict.confirmed"),
    chip: "status-green",
  },
  directional: {
    label: catalogText("ko", "components.companyProfileCrosscheck.verdict.directional"),
    chip: "status-in-progress",
  },
  contradicted: {
    label: catalogText("ko", "components.companyProfileCrosscheck.verdict.contradicted"),
    chip: "status-red",
  },
  unverified: {
    label: catalogText("ko", "components.companyProfileCrosscheck.verdict.unverified"),
    chip: "status-amber",
  },
};

/** 대조 결과에 따른 섹션 신뢰도 등급 — 결정론 부여 (S1 단계 7-A 표준). */
export function deriveCompetitiveSectionGrade(
  competitive:
    | { competitors: Array<{ name: string; note: string }>; positioning: string; degraded?: unknown }
    | undefined,
  crossCheck: CompetitiveCrossCheck | undefined,
  locale?: string | null,
): { grade: "A" | "B" | "B-" | "C" | "C-" | "D"; note: import("./localization/prose.ts").ProseValue } {
  const text = (suffix: string, params: Record<string, string | number | boolean> = {}) =>
    stageProse("s3", `company_profile.section.competitive.${suffix}`, params);
  if (
    !competitive ||
    competitive.degraded ||
    (competitive.competitors.length === 0 && !competitive.positioning.trim())
  ) {
    return { grade: "D", note: text("not_generated") };
  }
  if (!crossCheck) return { grade: "C", note: text("llm_before_crosscheck") };
  const confirmed = crossCheck.claims.filter((c) => c.verdict === "confirmed").length;
  const directional = crossCheck.claims.filter((c) => c.verdict === "directional").length;
  const contradicted = crossCheck.claims.filter((c) => c.verdict === "contradicted").length;
  const tail =
    contradicted > 0
      ? stageText(locale, "s3", "company_profile.section.competitive.tail_contradicted", { count: contradicted })
      : stageText(locale, "s3", "company_profile.section.competitive.tail");
  if (crossCheck.status === "cross_checked") {
    if (confirmed > 0)
      return {
        grade: "B-",
        note: text("cross_checked_confirmed", { confirmed, directional, tail }),
      };
    return { grade: "C", note: text("cross_checked_none", { directional, tail }) };
  }
  if (crossCheck.status === "research_only") {
    return { grade: "C", note: text("research_only", { tail }) };
  }
  return {
    grade: "C-",
    note: text("crosscheck_failed", {
      reason: crossCheck.note ?? stageText(locale, "s3", "company_profile.section.competitive.reason_unspecified"),
      tail,
    }),
  };
}

export interface CrossCheckInput {
  company: string;
  corpCode: string | null;
  competitive: { competitors: Array<{ name: string; note: string }>; positioning: string };
}

/** 대조 실행 — DART 원문 입수 실패·LLM 판정 실패 모두 결과에 사유를 남기고 throw하지 않는다. */
export async function crossCheckCompetitive(
  input: CrossCheckInput,
  outputLocale: string | null = defaultLocale,
): Promise<CompetitiveCrossCheck> {
  const loc: Locale = isLocale(outputLocale) ? outputLocale : defaultLocale;
  const checkedAt = new Date().toISOString();
  const claims = buildClaims(input.competitive, loc);

  // 경쟁사별 리서치 삼각검증 — 단계 2 공용 발췌와 별개로 경쟁사 조합 타겟 쿼리 (≤5회).
  const competitorNames = input.competitive.competitors.slice(0, 5).map((c) => c.name);
  let researchByCompetitor: Array<{ name: string; sources: WebSource[] }> = [];
  if (isWebResearchConfigured() && competitorNames.length > 0) {
    const lists = await Promise.all(
      competitorNames.map((name) =>
        tavilySearch(`${input.company} ${name} ${crosscheckData.competitorRelationQuery}`, { maxResults: 3 }),
      ),
    );
    researchByCompetitor = competitorNames.map((name, i) => ({ name, sources: lists[i] }));
  }
  const researchContext = researchByCompetitor
    .flatMap((r, ri) =>
      r.sources.map(
        (s, si) =>
          `[R${ri + 1}-${si + 1}] (${r.name} ${crosscheckData.relatedLabel}) ${s.title} (${s.url})\n${s.snippet}`,
      ),
    )
    .join("\n\n");

  // DART 최신 사업보고서 원문 입수
  let dartStatus: "ok" | "unavailable" | "not_applicable" = "not_applicable";
  let dartError: string | null = null;
  let dartContext = "";
  let dartReport: CompetitiveCrossCheck["dartReport"] = null;
  if (input.corpCode && isDartConfigured()) {
    dartStatus = "unavailable";
    const list = await searchDisclosures(input.corpCode, "business", 20, 12, loc);
    const report = list.found ? selectBusinessReport(list.disclosures) : null;
    if (!report) {
      dartError = list.error ?? stageText(loc, "s3", "crosscheck.dart_error.no_recent_report");
    } else {
      const doc = await fetchDisclosureText(report.rcept_no, loc);
      if (doc.available && doc.text) {
        dartStatus = "ok";
        dartContext = extractDisclosureContext(doc.text);
        if (doc.truncated) dartContext += crosscheckData.truncatedNotice;
        dartReport = {
          rceptNo: report.rcept_no,
          reportNm: report.report_nm,
          rceptDt: report.rcept_dt,
          // fetchFinancials와 동일한 DART 뷰어 URL 형식 (corp 단위 공시 목록)
          reportUrl: `https://dart.fss.or.kr/dsab007/main.do?option=corp&corp_code=${input.corpCode}`,
        };
      } else {
        dartError = doc.error ?? stageText(loc, "s3", "crosscheck.dart_error.extract_failed");
      }
    }
  }

  const notes: string[] = [];
  if (dartStatus === "unavailable")
    notes.push(
      stageText(loc, "s3", "crosscheck.note.dart_failed", {
        error: dartError ?? stageText(loc, "s3", "crosscheck.dart_error.unspecified"),
      }),
    );
  if (dartStatus === "not_applicable")
    notes.push(
      input.corpCode
        ? stageText(loc, "s3", "crosscheck.note.dart_unconfigured")
        : stageText(loc, "s3", "crosscheck.note.dart_not_applicable"),
    );

  const result: CompetitiveCrossCheck = {
    status: dartStatus === "ok" ? "cross_checked" : dartStatus === "unavailable" ? "dart_unavailable" : "research_only",
    checkedAt,
    dartReport,
    claims: [],
  };

  if (claims.length === 0) {
    result.note = stageText(loc, "s3", "crosscheck.note.no_claims");
    return result;
  }

  // LLM claim-by-claim verdict — only inside the evidence excerpts (disclosure text + targeted research).
  const rendered = renderPrompt("company_profile.crosscheck", {
    outputLocale: loc,
    params: {
      company: input.company,
      claimsBlock: claims.map((c, i) => `${i}. ${c}`).join("\n"),
      dartContext: dartContext || "(unavailable)",
      researchContext: researchContext || "(none)",
    },
  });
  const verdictJson = await completeOrFallback(rendered.messages, () => JSON.stringify({}), {
    maxTokens: 1500,
    agent: rendered.agent,
  });

  const fallbackNote =
    verdictJson.source === "synthesis" ? stageText(loc, "s3", "crosscheck.note.llm_unconfigured") : null;
  let parsed: {
    verdicts?: Array<{ index?: number; verdict?: string; source?: string; evidence?: string; url?: string }>;
  } = {};
  try {
    parsed = JSON.parse(
      verdictJson.text.slice(verdictJson.text.indexOf("{"), verdictJson.text.lastIndexOf("}") + 1),
    ) as typeof parsed;
    if (verdictJson.source === "synthesis") throw new Error("fallback");
  } catch {
    notes.push(fallbackNote ?? stageText(loc, "s3", "crosscheck.note.llm_failed"));
  }

  const srcOk = (s: string | undefined): s is CrossCheckSource =>
    s === "dart" || s === "research" || s === "dart+research";
  const urlOk = (u: string | undefined) => (typeof u === "string" && /^https?:\/\//.test(u) ? u : undefined);
  result.claims = claims.map((claim, i) => {
    const v = (parsed.verdicts ?? []).find((x) => x.index === i);
    const verdict =
      v && ["confirmed", "directional", "contradicted", "unverified"].includes(v.verdict ?? "")
        ? (v.verdict as ClaimVerdict)
        : "unverified";
    return {
      claim,
      verdict,
      source: srcOk(v?.source) ? v.source : "research",
      evidence:
        typeof v?.evidence === "string" && v.evidence.trim()
          ? v.evidence.trim().slice(0, 300)
          : stageText(loc, "s3", "crosscheck.claim.evidence_unavailable"),
      url: urlOk(v?.url),
    };
  });
  if (notes.length > 0) result.note = notes.join(" / ");
  return result;
}
