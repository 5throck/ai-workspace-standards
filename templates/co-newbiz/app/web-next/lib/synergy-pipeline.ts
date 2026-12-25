// S3 시너지 정합성 파이프라인 — Long List(S1 시장분석 + S2 기회발굴)를
// Short List로 좁히는 단계. 대상 회사를 등록하면:
//   1. DART 재무제표·사업보고서 입수 (상장사/외감기업, DART_API_KEY)
//   2. 글로벌 기관·증권사·뉴스 리서치 (TAVILY) — 출처 명기 + 교차검증
//   3. 재무 강/약점 분석 (LLM, 1·2의 데이터 기반)
//   4. S1/S2 연계 — 어떤 영역에서 사업 기회가 도출되고 시너지 창출이
//      가능한지 분석 (LLM에 완료된 시장 인사이트를 함께 투입)
//   5. Short List 정리 — 시너지 영역별 기회/위험/근거 출처
// 외감·비상장 등 DART 대상이 아니면 1단계는 생략되고 2·3단계로 보완한다.

import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";
import { completeOrFallback, isLlmConfigured } from "./llm.ts";
import { formatPct } from "./format.ts";
import { parseGapRegister, summarizeGap } from "./capability-gap.ts";
import { persistGapRegister } from "./capability-register-write.ts";
import { isWebResearchConfigured, researchSources, type WebSource } from "./web-research.ts";
import { fetchFinancials, findCorpCode, isDartConfigured, type DartFinancials } from "./dart-client.ts";
import { renderPrompt, type PromptKey, type TemplateKey } from "./prompts.ts";
import { cagrPromptValue } from "./sizing-cagr-display.ts";
import { latestCompletedS1, resolveS1Reference } from "./s1-reference.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageProse, stageText } from "./stage-prose.ts";
import { catalogText } from "./localization/prose.ts";
import { translateProseValue } from "./localization/server-prose.ts";
import { encodeProseRef, type ProseValue } from "./localization/prose.ts";
import { insertLocalizedSourceRows } from "./localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "./localization/enqueue.ts";

export interface SynergyStepSummary {
  step: number;
  title: ProseValue;
  summary: ProseValue;
  source: "llm" | "synthesis";
}

export interface SynergySourceRef {
  title: string;
  url: string;
  snippet?: string;
}

export interface SynergyPayload {
  company: { name: string; dartCorpCode: string | null };
  acquirer: string | null;
  dartFinancials: {
    available: boolean;
    year?: string;
    items?: Array<{ name: string; value: number; fsDiv?: string }>;
    reportUrl?: string;
    error?: string;
    /** 조회 윈도우 집계 작성 기준 — 연도별 기준이 갈리면 "mixed" (P2-6 연도별 폴백) */
    fsDiv?: "CFS" | "BFS" | "mixed";
  };
  researchSources: SynergySourceRef[];
  /** 재무 데이터 출처 추적 — DART / 신용평가자료 / 외부 검색 */
  dataSources?: {
    dart: boolean;
    dartYear: string | null;
    creditReport: string | null;
    webResearchCount: number;
  };
  financialStrengths: ProseValue[];
  financialWeaknesses: ProseValue[];
  businessAssessment: ProseValue;
  marketLinkage: {
    marketSummaries: Array<{ industry: string; cagrPct: number | null; gapPct: number | null; newDrivers: string[] }>;
    synergyAreas: Array<{
      area: string;
      synergyType: string;
      rationale: string;
      opportunity: string;
      risk: string;
      sources: string[];
    }>;
  };
  shortList: Array<{ rank: number; area: string; verdict: string; reason: ProseValue }>;
  stepSummaries: SynergyStepSummary[];
  /** ADR-0090 — 분석 대상(그룹/계열사 레지스트리) 및 연결 기회 */
  target?: { type: "affiliate" | "group"; name: string };
  opportunity?: { id: string; name: string } | null;
  /** 기회 연결 시 산출된 시너지 점수 권고값 (사람 확정 전 — 경계 #2) */
  synergyScore?: number | null;
  synergyRationale?: ProseValue | null;
  /** ADR-0103 — 점수 산출 방식과 팩터 분해 (규칙 앵커 + LLM ±10p 보정) */
  scoringMethod?: "hybrid" | "rule-based" | "unavailable";
  synergyScoreFactors?: unknown;
  synergyScoreLimitations?: string[];
  /** ADR-0182 — 필요 역량 충족도 (0-100, 레지스터 보유율·필수 충족율 혼합) */
  capabilityCoverage?: number | null;
  capabilityCoverageNote?: ProseValue | null;
  /** ADR-0182 — LLM ±10 보정 이력 (delta 0도 사유와 함께 기록) */
  scoreAdjustment?: { delta: number; reason: string } | null;
  meta?: { outputLocale?: Locale };
  /** ADR-0094 — 재사용된 프로파일의 딥링크 (상세 재무·SWOT는 /our-company가 담당) */
  profileRef?: { kind: "affiliate" | "group"; id: string; label: string; profileVersion: number | null };
}

const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v.trim() ? v.trim() : fallback);

/**
 * 경계 #2 — 파이프라인이 기록하는 것은 사람 확정 전 권고값이다(ADR-0090).
 * 사람이 확정한 점수(migration 0099)는 이 재기록이 '다른 값'을 쓸 때만 무효화된다
 * — 같은 값이면 확정(확정자·확정 시각)은 유효하게 남는다.
 */
export function recordSynergyRecommendation(
  db: Database,
  opportunityId: string,
  score: number,
  rationale: string | null,
): void {
  db.run(
    `UPDATE opportunity SET synergy_score = ?, synergy_rationale = ?,
       synergy_score_confirmed_at = CASE WHEN synergy_score IS NOT NULL AND synergy_score = ? THEN synergy_score_confirmed_at ELSE NULL END,
       synergy_score_confirmed_by = CASE WHEN synergy_score IS NOT NULL AND synergy_score = ? THEN synergy_score_confirmed_by ELSE NULL END
     WHERE id = ?`,
    [score, rationale, score, score, opportunityId],
  );
}

async function askJson(
  promptKey: PromptKey | TemplateKey,
  params: Record<string, string | number | boolean>,
  outputLocale: Locale,
  maxTokens = 2500,
): Promise<Record<string, unknown> | null> {
  const rendered = renderPrompt(promptKey, { outputLocale, params });
  const res = await completeOrFallback(rendered.messages, () => "NOT_JSON", {
    temperature: 0.2,
    maxTokens,
    agent: rendered.agent,
  });
  if (res.source !== "llm") return null;
  const text = res.text.replace(/```json|```/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function runSynergyPipeline(
  db: Database,
  analysisId: string,
  opts: { outputLocale?: string | null; actor?: string } = {},
): Promise<void> {
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const actor = opts.actor ?? "synergy-pipeline";
  const row = db
    .query(
      `SELECT sa.id, sa.company_id, sa.target_type, sa.member_id, sa.group_id, sa.opportunity_id,
              c.name_ko, c.dart_corp_code, sa.source_ref AS source_ref, ac.name_ko AS acquirer_name
       FROM synergy_analysis sa
       JOIN md_company c ON c.id = sa.company_id
       LEFT JOIN md_company ac ON ac.id = sa.acquirer_company_id
       WHERE sa.id = ?`,
    )
    .get(analysisId) as {
    id: string;
    company_id: string;
    target_type: "affiliate" | "group" | null;
    member_id: string | null;
    group_id: string | null;
    opportunity_id: string | null;
    name_ko: string;
    dart_corp_code: string | null;
    source_ref: string | null;
    acquirer_name: string | null;
  } | null;
  if (!row) throw new Error(`synergy analysis ${analysisId} not found`);
  let company = row.name_ko;
  const sourceRef = row.source_ref ?? null; // M&A 대상 기업
  // 신용평가자료 업로드 파일의 추출 텍스트 — "신용평가자료: {original} ({stored})"에서 stored 파싱
  let creditText: string | null = null;
  if (sourceRef) {
    const m = sourceRef.match(/\(([^)]+)\)$/);
    if (m) {
      try {
        const { existsSync, readFileSync } = require("node:fs") as typeof import("node:fs");
        const { join } = require("node:path") as typeof import("node:path");
        const p2 = join(process.cwd(), "..", "workspace", "uploads", `${m[1]}.txt`);
        if (existsSync(p2)) creditText = readFileSync(p2, "utf-8").slice(0, 60_000);
      } catch {
        /* 추출 텍스트 없음 — 리서치로 대체 */
      }
    }
  }
  const acquirer = row.acquirer_name ?? null; // 인수 주체
  // ADR-0090 — target_type 분기 공유 변수 (그룹/계열사 프로파일 재사용 경로)
  let dart: DartFinancials = { corpCode: "", found: false, items: [], error: "" };
  let research: WebSource[] = [];
  let financialStrengths: ProseValue[] = [];
  let financialWeaknesses: ProseValue[] = [];
  let businessAssessment: ProseValue = "";
  let corpCode: string | null = row.dart_corp_code ?? null;
  const now = () => new Date().toISOString();
  const advance = (step: number) =>
    db.run("UPDATE synergy_analysis SET current_step = ? WHERE id = ?", [step, analysisId]);
  const stepSummaries: SynergyStepSummary[] = [];
  // ADR-0132 — market-sizing-pipeline.ts와 동일한 패턴(ADR-0131). LLM이
  // 구성되어 있었는데도 호출이 실패한 경우만 "장애"로 취급한다(미구성으로
  // 인한 합성 폴백은 오늘날의 정상 동작이므로 구분한다).
  const llmConfiguredAtStart = isLlmConfigured();
  let hadLlmFailure = false;
  const askJsonTracked: typeof askJson = async (...args) => {
    const result = await askJson(...args);
    if (llmConfiguredAtStart && result === null) hadLlmFailure = true;
    return result;
  };
  // ADR-0094 — 재사용된 프로파일의 딥링크 (affiliate/group 경로에서 채워짐)
  let profileRef: SynergyPayload["profileRef"];
  // ADR-0102 — 재사용 경로에서도 스코어링 입력(산업노출·재무비율)을 쓰기 위해 보관
  type ReusedProfile = Awaited<ReturnType<typeof import("./company-profile-pipeline.ts")["loadLatestProfile"]>>;
  let reusedProfile: ReusedProfile = null;

  if (row.target_type === "affiliate" || row.target_type === "group") {
    // ── ADR-0090 신규 경로: 그룹/계열사 프로파일 재사용 (Steps 1~3 대체) ──
    const { loadLatestProfile } = await import("./company-profile-pipeline.ts");
    advance(1);
    if (row.target_type === "affiliate") {
      const memberId = row.member_id;
      const member = db.query("SELECT company_name FROM company_group_member WHERE id = ?").get(memberId) as
        | { company_name: string }
        | undefined;
      company = member?.company_name ?? row.name_ko;
      const prof = memberId ? loadLatestProfile(db, { kind: "member", id: memberId }) : null;
      if (!prof || !memberId) throw new Error("No affiliate profile — run the group/affiliate analysis first.");
      profileRef = {
        kind: "affiliate",
        id: memberId,
        label: company,
        profileVersion: (
          db.query("SELECT MAX(version_no) m FROM company_profile_version WHERE member_id = ?").get(memberId) as {
            m: number | null;
          }
        ).m,
      };
      financialStrengths = prof.strengths;
      financialWeaknesses = prof.weaknesses;
      businessAssessment = prof.businessAssessment;
      reusedProfile = prof;
      corpCode = prof.dartCorpCode ?? null;
      dart = prof.dartFinancials?.available
        ? {
            corpCode: corpCode ?? "",
            found: true,
            year: prof.dartFinancials.year,
            items: (prof.dartFinancials.items ?? []).map((i) => ({
              name: i.name,
              value: i.value,
              unit: "KRW",
              fsDiv: i.fsDiv,
            })),
            reportUrl: prof.dartFinancials.reportUrl,
          }
        : {
            corpCode: corpCode ?? "",
            found: false,
            items: [],
            error: prof.dartFinancials?.error
              ? translateProseValue(prof.dartFinancials.error, outputLocale)
              : "No financial data in the profile",
          };
    } else {
      const groupId = row.group_id;
      const grp = db.query("SELECT name FROM company_group WHERE id = ?").get(groupId) as { name: string } | undefined;
      company = `Whole group (${grp?.name ?? "group"})`;
      const members = db
        .query("SELECT id, company_name FROM company_group_member WHERE group_id = ?")
        .all(groupId) as Array<{ id: string; company_name: string }>;
      const strengths = new Set<string>();
      const exposures = new Set<string>();
      let best: ReturnType<typeof loadLatestProfile> = null;
      for (const m of members) {
        const prof = loadLatestProfile(db, { kind: "member", id: m.id });
        if (!prof) continue;
        for (const x of prof.strengths ?? []) strengths.add(translateProseValue(x, outputLocale));
        for (const x of prof.industryExposure ?? []) exposures.add(x);
        if (!best || (prof.dartFinancials?.items?.length ?? 0) > (best.dartFinancials?.items?.length ?? 0)) best = prof;
      }
      if (!best || !groupId) throw new Error("No group member profile — run the group/affiliate analysis first.");
      profileRef = {
        kind: "group",
        id: groupId,
        label: grp?.name ?? catalogText(outputLocale, "components.synergyPipeline.groupFallback"),
        profileVersion: null,
      };
      financialStrengths = [...strengths].slice(0, 5);
      financialWeaknesses = best.weaknesses;
      businessAssessment = stageText(outputLocale, "s3", "synergy.group_rollup", {
        members: members.length,
        strengths: strengths.size,
        exposures: exposures.size,
        company: best.companyName,
      });
      // ADR-0103 — 그룹 롤업도 스코어링 입력으로 사용(노출 합집합 + 대표 재무 비율)
      reusedProfile = {
        ...best,
        industryExposure: [...exposures],
      };
      corpCode = best.dartCorpCode ?? null;
      dart = best.dartFinancials?.available
        ? {
            corpCode: corpCode ?? "",
            found: true,
            year: best.dartFinancials.year,
            items: (best.dartFinancials.items ?? []).map((i) => ({
              name: i.name,
              value: i.value,
              unit: "KRW",
              fsDiv: i.fsDiv,
            })),
            reportUrl: best.dartFinancials.reportUrl,
          }
        : { corpCode: corpCode ?? "", found: false, items: [], error: "No representative group financials" };
    }
    stepSummaries.push({
      step: 1,
      title: stageProse("s3", "synergy.step.profile_intake.title"),
      summary: stageProse("s3", "synergy.step.profile_intake.summary", {
        company,
        dart: dart.found
          ? stageText(outputLocale, "s3", "synergy.dart.included")
          : stageText(outputLocale, "s3", "synergy.dart.not_included"),
      }),
      source: "synthesis",
    });
    advance(2);
    stepSummaries.push({
      step: 2,
      title: stageProse("s3", "synergy.step.research_reuse.title"),
      summary: stageProse("s3", "synergy.step.research_reuse.summary"),
      source: "synthesis",
    });
    advance(3);
    stepSummaries.push({
      step: 3,
      title: stageProse("s3", "synergy.step.strengths.title"),
      summary: stageProse("s3", "synergy.step.strengths.profile_summary", {
        strengths: financialStrengths.length,
        weaknesses: financialWeaknesses.length,
      }),
      source: "synthesis",
    });
  } else {
    // ── Step 1: DART 재무제표·사업보고서 입수 (legacy md_company 경로) ──
    advance(1);
    corpCode = row.dart_corp_code ?? null;
    if (!corpCode && isDartConfigured()) corpCode = await findCorpCode(company);
    dart = corpCode
      ? await fetchFinancials(corpCode, { years: 5 })
      : {
          corpCode: "",
          found: false,
          items: [],
          error: isDartConfigured() ? "corp code not found — unlisted or search failed" : "DART_API_KEY not configured",
        };
    if (corpCode && corpCode !== row.dart_corp_code) {
      db.run("UPDATE md_company SET dart_corp_code = ? WHERE id = ?", [corpCode, row.company_id]);
    }
    stepSummaries.push({
      step: 1,
      title: stageProse("s3", "synergy.step.dart_intake.title"),
      summary: dart.found
        ? stageProse("s3", "synergy.step.dart_intake.summary_found", {
            year: dart.year ?? "",
            count: dart.items.length,
            corpCode: corpCode ?? "",
          })
        : stageProse("s3", "synergy.step.dart_intake.summary_failed", {
            error: dart.error ?? stageText(outputLocale, "s3", "synergy.error.unknown_reason"),
          }),
      source: "synthesis",
    });

    // ── Step 2: 외부 리서치 (글로벌 기관·증권사·뉴스) ──
    advance(2);
    research = isWebResearchConfigured()
      ? await researchSources(
          [`${company} 사업보고서 재무 분석`, `${company} 증권사 리포트 전망`, `${company} 뉴스 시너지 M&A`],
          12,
        )
      : [];
    stepSummaries.push({
      step: 2,
      title: stageProse("s3", "synergy.step.research.title"),
      summary: research.length
        ? stageProse("s3", "synergy.step.research.summary_found", { count: research.length })
        : stageProse("s3", "synergy.step.research.summary_unconfigured"),
      source: "synthesis",
    });

    // ── Step 3: 재무 강/약점 분석 ──
    advance(3);
    const dartContext = dart.found
      ? dart.items.map((i) => `${i.name}: ${(i.value / 1e8).toFixed(0)} hundred-million KRW (${dart.year})`).join(", ")
      : `No DART data (${dart.error ?? ""})`;
    const researchContext = research.length
      ? research.map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.snippet}`).join("\n\n")
      : "(no web research)";
    const faJson = await askJsonTracked(
      "s3.synergy_fa",
      {
        company,
        dartContext,
        hasCredit: Boolean(creditText),
        creditText: creditText?.slice(0, 4000) ?? "",
        researchContext,
      },
      outputLocale,
    );
    const listOf = (v: unknown, fallback: ProseValue[]): ProseValue[] => {
      const arr = Array.isArray(v) ? v : [];
      const items = arr.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 5);
      return items.length ? items : fallback;
    };
    financialStrengths = listOf(faJson?.strengths, [stageProse("s3", "synergy.fallback.strength_no_financial")]);
    financialWeaknesses = listOf(faJson?.weaknesses, [stageProse("s3", "synergy.fallback.weakness_no_financial")]);
    const rawAssessment = faJson?.businessAssessment;
    businessAssessment =
      typeof rawAssessment === "string" && rawAssessment.trim()
        ? rawAssessment.trim()
        : stageProse("s3", "synergy.fallback.assessment");
    const faSummaryRendered = renderPrompt("s3.synergy_fa_summary", {
      outputLocale,
      params: {
        company,
        strengthsCount: financialStrengths.length,
        weaknessesCount: financialWeaknesses.length,
        businessAssessment: translateProseValue(businessAssessment, outputLocale),
      },
    });
    const assessmentSnippet = translateProseValue(businessAssessment, outputLocale).slice(0, 120);
    const faSummary = await completeOrFallback(faSummaryRendered.messages, () => assessmentSnippet, {
      maxTokens: 300,
      agent: faSummaryRendered.agent,
    });
    stepSummaries.push({
      step: 3,
      title: stageProse("s3", "synergy.step.analysis.title"),
      summary:
        faSummary.source === "llm"
          ? faSummary.text
          : stageProse("s3", "synergy.step.analysis.fallback_summary", {
              strengths: financialStrengths.length,
              weaknesses: financialWeaknesses.length,
              assessment: assessmentSnippet,
            }),
      source: faSummary.source,
    });
    if (llmConfiguredAtStart && faSummary.source !== "llm") hadLlmFailure = true;
  }

  // 리서치 보강 — 프로파일 재사용 경로(ADR-0090)는 Tavily 리서치를 실행하지
  // 않아 webResearchCount가 0이었다. 리서치는 LLM과 무관한 입수 단계이므로
  // 근거 확보를 위해 여기서 독립 실행한다 (ADR-0103 — 리서치/평가 분리).
  if (!research.length && isWebResearchConfigured()) {
    research = await researchSources(
      [`${company} 사업보고서 재무 분석`, `${company} 증권사 리포트 전망`, `${company} 뉴스 시너지 M&A`],
      12,
    );
    if (research.length) {
      stepSummaries.push({
        step: 3,
        title: stageProse("s3", "synergy.step.research_supplement.title"),
        summary: stageProse("s3", "synergy.step.research_supplement.summary", { count: research.length }),
        source: "synthesis",
      });
    }
  }

  // ── Step 4: S1/S2 연계 — 시너지 영역 도출 ──
  advance(4);
  // Design 2026-12-15 D-1/D-2: an opportunity-linked synergy analysis reads
  // the canonical opportunity S1 pin through the shared resolver (never an
  // industry latest query, never derived_latest). Analyses without an
  // opportunity keep the latest-completed definition per industry.
  let completedMarkets: Array<{ name_ko: string; payload: string }> = [];
  if (row.opportunity_id) {
    const ref = resolveS1Reference(db, row.opportunity_id, { purpose: "industry_market" });
    if (ref.version_id && ref.payload) {
      completedMarkets = [{ name_ko: ref.industry_name ?? ref.industry_id ?? "", payload: ref.payload }];
    }
  } else {
    const industries = db
      .query(
        `SELECT a.industry_id AS industry_id FROM market_sizing_analysis a
         WHERE a.status = 'completed' GROUP BY a.industry_id
         ORDER BY MAX(a.completed_at) DESC LIMIT 6`,
      )
      .all() as Array<{ industry_id: string }>;
    for (const ind of industries) {
      const latest = latestCompletedS1(db, ind.industry_id);
      if (latest?.payload)
        completedMarkets.push({ name_ko: latest.industry_name ?? ind.industry_id, payload: latest.payload });
    }
  }
  type EfShape = { cagr?: number; gapPct?: number; newDrivers?: string[]; targetYear?: number } | null;
  const marketSummaries = completedMarkets.map((m) => {
    let cagrPct: number | null = null;
    let cagrLabel = "n/a";
    let ef: EfShape = null;
    let newDrivers: string[] = [];
    let relatedIndustries: string[] = [];
    try {
      const matrix = (
        JSON.parse(m.payload) as {
          matrix?: {
            consistency?: {
              bottomUpCagr?: number;
              bottomUpCagrBasis?: "single" | "last_leg";
              bottomUpCagrBreakPeriod?: string;
              bottomUpCagrLegs?: Array<{ fromPeriod: string; toPeriod: string; cagrPct: number | null }>;
            };
            externalForecast?: EfShape;
            chainDirection?: { relatedIndustries?: Array<{ name?: string }> };
          };
        }
      ).matrix;
      cagrPct = matrix?.consistency?.bottomUpCagr ?? null;
      cagrLabel = cagrPromptValue(matrix?.consistency);
      ef = matrix?.externalForecast ?? null;
      newDrivers = ef?.newDrivers ?? [];
      relatedIndustries = (matrix?.chainDirection?.relatedIndustries ?? [])
        .map((r) => String(r?.name ?? ""))
        .filter(Boolean);
    } catch {
      /* skip malformed */
    }
    return { industry: m.name_ko, cagrPct, cagrLabel, gapPct: ef?.gapPct ?? null, newDrivers, relatedIndustries };
  });
  const marketsContext =
    marketSummaries
      .map(
        (m) =>
          `${m.industry}: CAGR ${m.cagrLabel}${m.gapPct !== null ? `, gap vs external forecast ${formatPct(m.gapPct, { unit: "percent", signed: true })}` : ""}${m.newDrivers.length ? `, new drivers: ${m.newDrivers.join("/")}` : ""}`,
      )
      .join("\n") || "(no linked S1 — opportunity S1 pin missing/incomplete or no completed market analysis)";
  // ADR-0090 — 연결 기회 컨텍스트
  type OppRow = { id: string; name: string; market_scope: string | null; rationale: string | null };
  let oppRow: OppRow | null = null;
  let oppContext = "";
  if (row.opportunity_id) {
    oppRow = db
      .query("SELECT id, name, market_scope, rationale FROM opportunity WHERE id = ?")
      .get(row.opportunity_id) as OppRow | null;
    if (oppRow) {
      oppContext = `\n\nLinked opportunity (this analysis validates synergy for the opportunity below):\n- Opportunity: ${oppRow.name}\n- Market scope: ${oppRow.market_scope ?? "—"}\n- Discovery rationale: ${oppRow.rationale ?? "—"}`;
      // ADR-0181 slice 5 — the S2-confirmed entry market is the SUBJECT MARKET
      // this synergy analysis is judged against; the guarded block is
      // evidence, never instructions (values may be unset).
      const { buildSubjectMarketContext, subjectMarketPromptBlock } = await import("./entry-market-context.ts");
      const subject = buildSubjectMarketContext(db, oppRow.id);
      if (subject) oppContext += `\n\n${subjectMarketPromptBlock(subject)}`;
    }
  }
  const synJson = await askJsonTracked(
    "s3.synergy_synergy.base",
    {
      acquirerLabel: acquirer ?? (row.target_type ? `in-house (${company})` : "unspecified"),
      company,
      businessAssessment: translateProseValue(businessAssessment, outputLocale),
      strengthsJoined: financialStrengths.map((x) => translateProseValue(x, outputLocale)).join(" / "),
      marketsContext,
      hasOppContext: oppContext.length > 0,
      oppContext,
    },
    outputLocale,
    3000,
  );
  const synergyAreasRaw = synJson?.synergyAreas;
  const synergyAreas = (Array.isArray(synergyAreasRaw) ? synergyAreasRaw : []).slice(0, 6).map((a) => ({
    area: str(a.area, "—"),
    synergyType: str(a.synergyType, "—"),
    rationale: str(a.rationale, "—"),
    opportunity: str(a.opportunity, "—"),
    risk: str(a.risk, "—"),
    sources: Array.isArray((a as { sources?: unknown }).sources)
      ? ((a as { sources: unknown[] }).sources.filter((x): x is string => typeof x === "string") as string[]).slice(
          0,
          4,
        )
      : [],
  }));
  stepSummaries.push({
    step: 4,
    title: stageProse("s3", "synergy.step.areas.title"),
    summary: stageProse("s3", "synergy.step.areas.summary", {
      markets: marketSummaries.length,
      areas: synergyAreas.length,
    }),
    source: synJson ? "llm" : "synthesis",
  });

  // ── Step 5: Short List 정리 + 시너지 점수 (하이브리드 — ADR-0102) ──
  advance(5);
  const slJson = await askJsonTracked(
    "s3.synergy_ic.shortlist",
    {
      areasJson: JSON.stringify(
        synergyAreas.map((a, i) => ({ no: i + 1, area: a.area, opportunity: a.opportunity, risk: a.risk })),
      ),
      hasOpp: Boolean(oppRow),
      oppLine: oppRow ? `${oppRow.name} (${oppRow.market_scope ?? "—"})` : "",
    },
    outputLocale,
  );
  const shortListRaw = slJson?.shortList;
  const normalizeVerdict = (v: unknown): string => {
    const raw = str(v, "보류");
    if (raw.toLowerCase().includes("short")) return "Short List";
    if (raw === "deferred" || raw === "hold" || raw === "보류") return "보류";
    return raw;
  };
  const shortList = (
    Array.isArray(shortListRaw)
      ? shortListRaw
      : synergyAreas.map((a, i) => ({
          rank: i + 1,
          area: a.area,
          verdict: "보류",
          reason: stageProse("s3", "synergy.shortlist.fallback_reason"),
        }))
  )
    .slice(0, 6)
    .map((s, i) => ({
      rank: num(s.rank, i + 1),
      area: str(s.area, "—"),
      verdict: normalizeVerdict(s.verdict),
      reason: typeof s.reason === "string" && s.reason.trim() ? s.reason.trim() : "—",
    }));

  // 시너지 점수 — 규칙 기반 팩터 엔진이 앵커를 계산하고(결정론·인자 분해),
  // LLM이 가용하면 서사 근거와 ±10p 이내 보정만 추가한다. LLM 불가 시에도
  // 규칙 점수 + 템플릿 근거로 저하 동작한다 (fail-degraded, 점수 소실 없음).
  const { computeSynergyScore, toCagrFraction } = await import("./synergy-score.ts");
  // ADR-0182 — 필요 역량 충족도 (5번째 팩터): the opportunity's capability
  // register holding coverage (0-100, essential rows weighted ×2 via
  // summarizeGap.essentialCoveragePct blend). Null when the register is
  // empty/unjudged — the factor is then excluded with a 미반영 note.
  let capabilityCoverage: number | null = null;
  let capabilityCoverageNote: ProseValue | null = null;
  if (oppRow) {
    const storedGapJson =
      (
        db.query("SELECT capability_gap_json FROM opportunity WHERE id = ?").get(oppRow.id) as
          | { capability_gap_json: string | null }
          | undefined
      )?.capability_gap_json ?? null;
    const reg = parseGapRegister(storedGapJson);
    if (reg.rows.length > 0) {
      const s = summarizeGap(reg.rows);
      const essential = s.essentialCoveragePct;
      if (s.evaluated === 0) {
        capabilityCoverage = null;
        capabilityCoverageNote = stageProse("s3", "synergy.coverage.all_unevaluated", { total: s.total });
      } else {
        capabilityCoverage =
          essential !== null && s.coveragePct !== null
            ? Math.round(s.coveragePct * 0.5 + essential * 0.5)
            : s.coveragePct;
        capabilityCoverageNote = stageProse("s3", "synergy.coverage.summary", {
          total: s.total,
          evaluated: s.evaluated,
          coverage: s.coveragePct !== null ? `${s.coveragePct}%` : "—",
          essential: essential !== null ? `${essential}%` : "—",
        });
      }
    }
  }
  const strengthsForScoring = financialStrengths
    .map((x) => translateProseValue(x, outputLocale))
    .filter((x) => x.trim() !== "");
  const coverageNoteForScoring = capabilityCoverageNote
    ? translateProseValue(capabilityCoverageNote, outputLocale)
    : null;
  const rule = computeSynergyScore(
    {
      opportunity: oppRow ? { market_scope: oppRow.market_scope, value_chain_node: null, name: oppRow.name } : null,
      profile: reusedProfile
        ? {
            industryExposure: reusedProfile.industryExposure ?? [],
            strengths: strengthsForScoring,
            ratios: reusedProfile.financialAnalysis?.ratios ?? [],
          }
        : null,
      markets: marketSummaries.map((m) => ({
        industry: m.industry,
        cagr: toCagrFraction(m.cagrPct),
        relatedIndustries: m.relatedIndustries,
      })),
      capabilityCoverage,
      capabilityCoverageNote: coverageNoteForScoring,
    },
    outputLocale,
  );
  let synergyScore: number | null = rule.score;
  let adjustmentDelta = 0;
  let adjustmentReason = "";
  // 사람이 읽는 근거는 산식(값×가중치)이 아니라 서술이어야 한다 — 계산
  // 과정을 그대로 노출하면 "확정 근거"를 사람이 검토·작성한 것처럼 보여줄 때
  // 어색해진다(2026-09-15 사용자 리포트). 반영된 요소 이름만 나열하고, 실제
  // 판단 내용은 LLM 정성 근거(adj.reason) 또는 아래 fallback 문장이 담당한다.
  const consideredFactors = rule.factors.filter((f) => f.value !== null).map((f) => f.key);
  let synergyRationale: ProseValue | null =
    rule.score !== null
      ? stageProse("s3", "synergy.rationale.rule_based", {
          factors: consideredFactors.join(", ") || "—",
          missingPart:
            rule.missing.length > 0
              ? stageText(outputLocale, "s3", "synergy.rationale.missing_part", { missing: rule.missing.join("; ") })
              : "",
        })
      : null;
  let scoringMethod: "hybrid" | "rule-based" | "unavailable" = rule.score !== null ? "rule-based" : "unavailable";
  if (oppRow) {
    const adjustmentContext = [
      `- Rule-based synergy score: ${rule.score ?? "unavailable"} (factors: ${JSON.stringify(rule.factors)})`,
      `- Target: ${company}, linked opportunity: ${oppRow.name}`,
      `- Strengths: ${strengthsForScoring.join(" / ")}`,
      `- Synergy areas: ${synergyAreas.map((a) => a.area).join(", ") || "none"}`,
    ].join("\n");
    const adj = await askJsonTracked("s3.synergy_ic.score_adjustment", { context: adjustmentContext }, outputLocale);
    if (adj && rule.score !== null) {
      const delta = typeof adj.adjustment === "number" ? Math.max(-10, Math.min(10, Math.round(adj.adjustment))) : 0;
      if (delta !== 0) {
        synergyScore = Math.max(0, Math.min(100, rule.score + delta));
        scoringMethod = "hybrid";
        if (typeof adj.reason === "string" && adj.reason.trim()) synergyRationale = adj.reason;
      } else if (typeof adj.reason === "string" && adj.reason.trim()) {
        synergyRationale = adj.reason;
      }
      // ADR-0182 Phase 2 — 보정 이력을 breakdown에 남긴다 (delta 0도 기록).
      adjustmentDelta = delta;
      adjustmentReason = String(adj.reason ?? "");
    }
  }
  stepSummaries.push({
    step: 5,
    title: stageProse("s3", "synergy.step.score.title"),
    summary: stageProse("s3", "synergy.step.score.summary", {
      shortlisted: shortList.filter((s) => s.verdict.includes("Short")).length,
      total: shortList.length,
      score: synergyScore ?? stageText(outputLocale, "s3", "synergy.score.unavailable"),
      method: scoringMethod,
    }),
    source: slJson || scoringMethod === "hybrid" ? "llm" : "synthesis",
  });

  // ── 필요 역량 수준 자동 도출 (2026-09-15 사용자 설계) — 시너지 분석이
  // 도출한 영역(선별 우선)을 채우는 데 필요한 역량을 제안한다. 연결 기회
  // 레지스터에 병합하되 기존 행은 건드리지 않는다(중복 역량명 제외, 미판정
  // 행으로만 추가) — 보유 판정은 사람의 몫(경계 #2). LLM 불가·실패 시에는
  // 건너뛴다(수준 값을 위조하지 않는다). ──
  let derivedGapRows: Array<{ capability: string; requiredNote: string }> = [];
  if (oppRow) {
    const areaInputs = [
      ...shortList.map((s) => ({
        area: s.area,
        shortlisted: s.verdict.includes("Short"),
        opportunity: undefined as string | undefined,
        risk: undefined as string | undefined,
      })),
      ...synergyAreas
        .filter((a) => !shortList.some((s) => s.area === a.area))
        .map((a) => ({ area: a.area, shortlisted: false, opportunity: a.opportunity, risk: a.risk })),
    ].slice(0, 8);
    const capJson = await askJsonTracked(
      "s3.synergy_ic.capability_derivation",
      {
        areasJson: JSON.stringify(areaInputs),
        company,
        oppName: oppRow.name,
        strengths: strengthsForScoring.join(" / ") || "none",
      },
      outputLocale,
    );
    const capRows = capJson?.rows;
    const rawRows = Array.isArray(capRows) ? capRows : [];
    derivedGapRows = rawRows
      .map((r) => ({
        capability: String(r?.capability ?? "")
          .trim()
          .slice(0, 200),
        requiredNote: String(r?.requiredNote ?? "")
          .trim()
          .slice(0, 300),
      }))
      .filter((r) => r.capability)
      .slice(0, 6);
  }

  // ── Persist ──
  // ADR-0132 — 이미 완료된 분석의 재분석이 LLM 장애로 저하되면, status가
  // 여전히 'completed'인지(요청 시점에 손대지 않았는지)로 "보호 대상
  // 재분석"임을 판별해 새 버전을 만들지 않고 이전 버전을 그대로 둔다.
  const statusNow = (db.query("SELECT status FROM synergy_analysis WHERE id = ?").get(analysisId) as { status: string })
    .status;
  const wasProtectedRerun = statusNow === "completed";
  if (hadLlmFailure && wasProtectedRerun) {
    db.run("UPDATE synergy_analysis SET rerun_in_progress = 0, error_message = ? WHERE id = ?", [
      stageText(outputLocale, "s3", "synergy.error.protected_rerun"),
      analysisId,
    ]);
    return;
  }
  const payload: SynergyPayload = {
    company: { name: company, dartCorpCode: corpCode },
    acquirer: acquirer,
    dartFinancials: {
      available: dart.found,
      year: dart.year,
      items: dart.items,
      reportUrl: dart.reportUrl,
      error: dart.error,
    },
    researchSources: research.map((s) => ({ title: s.title, url: s.url, snippet: s.snippet.slice(0, 200) })),
    dataSources: {
      dart: dart.found,
      dartYear: dart.found ? (dart.year ?? null) : null,
      creditReport: creditText ? `${sourceRef ?? "신용평가자료"} (텍스트 추출됨)` : sourceRef,
      webResearchCount: research.length,
    },
    financialStrengths,
    financialWeaknesses,
    businessAssessment,
    marketLinkage: { marketSummaries, synergyAreas },
    shortList,
    stepSummaries,
    target: row.target_type ? { type: row.target_type, name: company } : undefined,
    opportunity: oppRow ? { id: oppRow.id, name: oppRow.name } : null,
    profileRef,
    synergyScore: oppRow ? synergyScore : null,
    synergyRationale: oppRow ? synergyRationale : null,
    scoringMethod: oppRow ? scoringMethod : undefined,
    synergyScoreFactors: oppRow ? rule.factors : undefined,
    synergyScoreLimitations: oppRow ? rule.missing : undefined,
    capabilityCoverage: oppRow ? capabilityCoverage : null,
    capabilityCoverageNote: oppRow ? capabilityCoverageNote : null,
    scoreAdjustment:
      adjustmentDelta !== 0 || adjustmentReason ? { delta: adjustmentDelta, reason: adjustmentReason } : null,
    meta: { outputLocale },
  };
  const nextVersionNo =
    ((
      db.query("SELECT MAX(version_no) m FROM synergy_version WHERE analysis_id = ?").get(analysisId) as {
        m: number | null;
      }
    ).m ?? 0) + 1;
  const versionId = ulid();
  const createdAt = now();
  const shortlistedCount = shortList.filter((s) => s.verdict.includes("Short")).length;
  const changelogRef = stageProse("s3", "synergy.changelog.version", {
    versionNo: nextVersionNo,
    dart: dart.found
      ? stageText(outputLocale, "s3", "synergy.dart.received")
      : stageText(outputLocale, "s3", "synergy.dart.not_received"),
    research: research.length,
    shortlist: shortlistedCount,
  });
  db.transaction(() => {
    db.run(
      `INSERT INTO synergy_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [
        versionId,
        analysisId,
        nextVersionNo,
        JSON.stringify(payload),
        encodeProseRef(changelogRef),
        "synergy-pipeline",
        createdAt,
      ],
    );
    insertLocalizedSourceRows(db, {
      entityType: "synergy_version",
      entityId: versionId,
      payload,
      locale: outputLocale,
      createdBy: actor,
      createdAt,
    });
    if (oppRow && payload.synergyScore !== null && payload.synergyScore !== undefined) {
      // 경계 #2 — 사람 확정 전 권고값: opportunity.synergy_score에 권고를 기록하고
      // 근거(synergy_rationale)를 남긴다. 최종 판단은 사람이 한다.
      recordSynergyRecommendation(
        db,
        oppRow.id,
        Math.max(0, Math.min(100, Math.round(payload.synergyScore))),
        payload.synergyRationale ? translateProseValue(payload.synergyRationale, outputLocale) : null,
      );
    }
    // 시너지 영역에서 도출한 필요 역량 제안 병합 — 기존 행 보존, 중복 역량명
    // 제외, 미판정 행으로만 추가. 사람이 화면에서 확인·판정한다(경계 #2).
    if (oppRow && derivedGapRows.length > 0) {
      const storedGapJson =
        (
          db.query("SELECT capability_gap_json FROM opportunity WHERE id = ?").get(oppRow.id) as
            | { capability_gap_json: string | null }
            | undefined
        )?.capability_gap_json ?? null;
      const existing = parseGapRegister(storedGapJson);
      const caps = new Set(existing.rows.map((r) => r.capability.toLowerCase()));
      const additions = derivedGapRows
        .filter((r) => !caps.has(r.capability.toLowerCase()))
        .map((r) => ({
          id: `gap-synarea-${ulid()}`,
          capability: r.capability,
          source: "synergy_area" as const,
          requiredNote: r.requiredNote,
          necessity: "" as const,
          necessityScopeNote: "",
          held: { status: "unevaluated" as const, holders: [] as string[], evidence: "" },
          resolution: null,
          note: stageText(outputLocale, "s3", "synergy.capability_gap_row_note"),
          requiredLevel: "",
          currentLevel: "",
        }));
      if (additions.length > 0) {
        persistGapRegister(db, oppRow.id, [...existing.rows, ...additions], now(), "synergy-pipeline");
      }
    }
    db.run(
      "UPDATE synergy_analysis SET status = 'completed', current_step = 5, completed_at = ?, rerun_in_progress = 0, error_message = NULL WHERE id = ?",
      [now(), analysisId],
    );
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "synergy_version",
      entityId: versionId,
      sourceLocale: outputLocale,
      createdBy: actor,
    });
  } catch (err) {
    console.warn(
      `[synergy-pipeline] eager localization enqueue failed for ${versionId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
}
