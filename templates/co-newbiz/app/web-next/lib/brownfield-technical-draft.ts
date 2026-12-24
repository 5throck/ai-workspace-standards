// brownfield-technical-draft.ts — S7 기술 평가 자동 초안(ADR-0141).
// 기술 평가 항목(S3 역량 갭 시딩)은 숫자 루브릭으로 판정할 수 없다 — 대신
// 3가지 근거(최근 3년 DART 공시 제목, 회사 AI 프로파일, 항목별 웹 검색)를
// 모아 LLM이 근거 기반 판정 초안을 만든다(ADR-0118 screening-draft와 같은
// 원칙: 근거가 없으면 판정하지 않는다). 근거로 확인되지 않은 항목은 판정
// 제안 없이 "확인 안됨" 사유를 명확히 돌려준다 — 어떤 판정값도 날조하지
// 않는다. 초안은 저장되지 않고 사람이 확인·수정한 뒤 기존 판정 저장(PUT
// eval-state, ADR-0139)으로 확정된다(경계 #2 — 판정은 항상 사람).
import type { LlmOrFallback } from "./llm.ts";
import type { WebSource } from "./web-research.ts";
import type { CompanyProfilePayload } from "./company-profile-pipeline.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";

export interface TechnicalCriterionInput {
  id: string;
  label: string;
  description: string | null;
}

/** LLM이 내릴 수 있는 판정 — "unverified"는 "근거로 확인 안 됨"을 뜻하는
 * 명시적 답변이지 판정 제안이 아니다(클라이언트에서 status=null로 표시). */
export type TechnicalVerdict = "pass" | "partial" | "fail" | "unverified";

export interface TechnicalDraft {
  verdict: TechnicalVerdict;
  rationale: string;
  /** 웹 근거 인용이 있을 때만 — 근거 번호(source_index)로 복원한 URL. */
  source_url: string | null;
  /** 모델이 돌려준 근거 번호(1부터, 웹 근거 뒤에 사업보고서 발췌가 이어짐) — 호출부가 발췌로 매핑한다. */
  source_index?: number | null;
}

/** AI 프로파일 → 근거 텍스트 블록(강점·약점·종합평가·산업 노출·포지셔닝).
 *  경쟁사는 확정 레지스트리(ADR-0142)가 우선 — 없으면 payload 제안을
 *  "미확정" 표기와 함께 쓴다(제안을 확정처럼 서술하지 않기 위함). */
export function profileEvidenceBlock(
  profile: CompanyProfilePayload | null,
  confirmedCompetitors?: Array<{ name: string; note: string | null }>,
): string {
  if (!profile) return "None — no AI analysis has been run yet.";
  const competitorLine =
    confirmedCompetitors && confirmedCompetitors.length > 0
      ? `Competitors (confirmed): ${confirmedCompetitors.map((c) => `${c.name}(${c.note ?? "—"})`).join(" / ")}`
      : profile.competitive?.competitors && profile.competitive.competitors.length > 0
        ? `Competitors (unconfirmed — AI proposal): ${profile.competitive.competitors.map((c) => `${c.name}(${c.note})`).join(" / ")}`
        : null;
  const lines = [
    `Overall assessment: ${profile.businessAssessment || "—"}`,
    profile.strengths.length > 0 ? `Strengths: ${profile.strengths.join(" / ")}` : "Strengths: —",
    profile.weaknesses.length > 0 ? `Weaknesses: ${profile.weaknesses.join(" / ")}` : "Weaknesses: —",
    profile.industryExposure.length > 0
      ? `Industry exposure: ${profile.industryExposure.join(" / ")}`
      : "Industry exposure: —",
    profile.competitive?.positioning ? `Competitive positioning: ${profile.competitive.positioning}` : null,
    competitorLine,
  ].filter((x): x is string => x != null);
  return lines.join("\n");
}

/** 공시 목록 → 근거 텍스트 블록(접수일·제목). */
export function disclosureEvidenceBlock(disclosures: Array<{ rcept_dt: string; report_nm: string }>): string {
  if (disclosures.length === 0) return "None — DART not linked or no disclosures in the last 3 years";
  return disclosures.map((d) => `- ${d.rcept_dt} ${d.report_nm}`).join("\n");
}

/** 웹 근거 → 항목별 블록(screening-draft와 같은 [번호] 인용 형식). */
export function webEvidenceBlock(webByCriterion: Map<string, WebSource[]>, items: TechnicalCriterionInput[]): string {
  const parts: string[] = [];
  for (const it of items) {
    const sources = webByCriterion.get(it.id) ?? [];
    if (sources.length === 0) continue;
    parts.push(
      `${it.id}:\n${sources.map((s, i) => `  [${i + 1}] ${s.title}\n  URL: ${s.url}\n  ${s.snippet.slice(0, 200)}`).join("\n")}`,
    );
  }
  return parts.length > 0 ? parts.join("\n\n") : "None — search not configured or no evidence found";
}

/** LLM user 프롬프트 본문 — 근거 3종을 나열하고 JSON 전용 응답을 요구한다.
 * "unverified"를 정당한 답변으로 명시해 추측 판정을 차단한다. */
export function renderTechnicalDraftPrompt(
  companyName: string,
  items: TechnicalCriterionInput[],
  blocks: {
    profile: string;
    disclosures: string;
    web: string /** ADR-0199: business report body excerpts — absent keeps the original output. */;
    businessReport?: string;
  },
  outputLocale: Locale = defaultLocale,
) {
  const itemsBlock = items
    .map((it) => `- ${it.id} — ${it.label}${it.description ? `: ${it.description}` : ""}`)
    .join("\n");
  return blocks.businessReport !== undefined
    ? renderPrompt("s7.screening_draft.technical_report", {
        outputLocale,
        params: {
          companyName,
          itemsBlock,
          profile: blocks.profile,
          disclosures: blocks.disclosures,
          web: blocks.web,
          businessReport: blocks.businessReport,
        },
      })
    : renderPrompt("s7.screening_draft.technical", {
        outputLocale,
        params: {
          companyName,
          itemsBlock,
          profile: blocks.profile,
          disclosures: blocks.disclosures,
          web: blocks.web,
        },
      });
}

export function technicalDraftUserContent(
  companyName: string,
  items: TechnicalCriterionInput[],
  blocks: {
    profile: string;
    disclosures: string;
    web: string /** ADR-0199: business report body excerpts — absent keeps the original output. */;
    businessReport?: string;
  },
  outputLocale: Locale = defaultLocale,
): string {
  return renderTechnicalDraftPrompt(companyName, items, blocks, outputLocale).messages[1]?.content ?? "";
}

const VERDICTS = new Set(["pass", "partial", "fail", "unverified"]);

/** LLM 응답 → 항목별 초안 (순수 함수). verdict 화이트리스트 검증, 근거
 * 인용(source_index)으로 웹 출처 복원. LLM 응답이 없거나 파싱 실패면
 * 빈 맵 — 호출부가 전 항목 "확인 안됨"으로 처리한다. */
export function parseTechnicalDrafts(
  llmRes: LlmOrFallback,
  webByCriterion: Map<string, WebSource[]>,
  items: TechnicalCriterionInput[],
): Record<string, TechnicalDraft> {
  const drafts: Record<string, TechnicalDraft> = {};
  if (llmRes.source !== "llm") return drafts;
  const start = llmRes.text.indexOf("{");
  const end = llmRes.text.lastIndexOf("}");
  if (start === -1 || end <= start) return drafts;
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(llmRes.text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  const raw = (parsed?.drafts ?? null) as Record<string, Record<string, unknown>> | null;
  if (!raw) return drafts;
  for (const it of items) {
    const d = raw[it.id];
    if (!d) continue;
    const verdictRaw = d.verdict === "insufficient" ? "unverified" : d.verdict;
    const verdict =
      typeof verdictRaw === "string" && VERDICTS.has(verdictRaw) ? (verdictRaw as TechnicalVerdict) : null;
    if (!verdict) continue;
    const srcIdx = typeof d.source_index === "number" ? Math.floor(d.source_index) - 1 : -1;
    const sources = webByCriterion.get(it.id) ?? [];
    const src = srcIdx >= 0 && srcIdx < sources.length ? sources[srcIdx] : null;
    drafts[it.id] = {
      verdict,
      rationale: typeof d.rationale === "string" ? d.rationale.trim().slice(0, 300) : "",
      source_url: src?.url ?? null,
      source_index: typeof d.source_index === "number" ? Math.floor(d.source_index) : null,
    };
  }
  return drafts;
}
