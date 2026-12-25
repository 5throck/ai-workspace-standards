// POST /api/brownfield/[oppId]/targets/[targetId]/screening-draft — S7 스크리닝
// 판정(t-01~t-09) LLM 초안 (ADR-0118 계약). 증거는 두 종류다(사용자 결정,
// 2026-09-16 — "이미 기 확보한 정보는 재수집하지 않는다"):
//   1) 기확보 정보 — DART 재무 facts(5개년), 회사 AI 프로파일, 최근 3년 공시
//      제목. 재무로 판정 가능한 항목(t-08 재무적 매력도)은 검색하지 않고 이
//      근거로 판정한다. 나머지 항목의 판정 참조용으로도 프롬프트에 함께 넣는다.
//   2) 웹검색 근거(lib/web-research.ts) — 기확보 정보로 못 판정하는 항목만
//      후보 회사 × 체크리스트 항목 단위로 확보한다.
// 근거가 있는 항목만 판정 초안을 만들고, 못 찾은 항목은 판정하지 않는다 — 전
// 항목을 억지로 채우지 않는다. 검색 미설정이면 기확보 근거로만 시도한다.
// 저장은 없다 — 초안은 사람이 확인·수정한 뒤 기존 POST .../targets/{targetId}
// (판정 저장)로 확정된다. 저장 경로는 LLM을 전혀 모른다.
import { getDb } from "../../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../../../lib/envelope.ts";
import { notSelectedResponse } from "../../../../../../../lib/selected-guard.ts";
import { completeOrFallback, type LlmOrFallback } from "../../../../../../../lib/llm.ts";
import { isWebResearchConfigured, researchSources, type WebSource } from "../../../../../../../lib/web-research.ts";
import { screeningItemsForLocale, insertTargetEvidence } from "../../../../../../../lib/brownfield-targets.ts";
import { targetEvalStates } from "../../../../../../../lib/brownfield-eval-criteria.ts";
import { parseGapRegister } from "../../../../../../../lib/capability-gap.ts";
import { renderPrompt } from "../../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../../../lib/stage-prose.ts";
import { getCompanyFinancialFacts, factRowsToDartItems } from "../../../../../../../lib/dart-financial-facts.ts";
import { deriveFinancialAnalysis } from "../../../../../../../lib/company-financials.ts";
import { loadLatestProfile } from "../../../../../../../lib/company-profile-pipeline.ts";
import { listConfirmedCompetitors } from "../../../../../../../lib/company-competitors.ts";
import { searchDisclosures } from "../../../../../../../lib/dart-client.ts";
import { profileEvidenceBlock } from "../../../../../../../lib/brownfield-technical-draft.ts";

interface ItemDraft {
  verdict: "confirmed" | "probable" | "partial" | "unfulfilled" | "insufficient";
  rationale: string;
  source_url: string | null;
  /** 근거 구분 — secured: 기확보 정보(DART 재무 facts 등), web: 웹검색. */
  kind?: "secured" | "web";
}

// 판정 척도(사용자 결정, 2026-09-16) — 5단 세분화. 해당없음/예외는 폐기하고
// "근거 부족"을 정식 판정으로 넣어 전 항목 제안 커버리지를 확보한다.
const HELD_STATUS_EN: Record<string, string> = {
  leading: "industry leading",
  average: "industry average",
  partial: "partially held",
  none: "not held",
};

function parseJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const VERDICTS = new Set(["confirmed", "probable", "partial", "unfulfilled", "insufficient"]);

/** LLM 응답 → 항목별 초안 (순수 함수, 테스트 가능성을 위해 export).
 * 화이트리스트 정규화: verdict enum 검증, 근거 인용(source_index)으로 출처
 * 복원, 근거·판정 없는 항목은 초안 자체를 만들지 않는다. */
export function parseScreeningDrafts(
  llmRes: LlmOrFallback,
  evidence: Map<string, WebSource[]>,
  openItems: Array<{ id: string }>,
): Record<string, ItemDraft> {
  const drafts: Record<string, ItemDraft> = {};
  if (llmRes.source !== "llm") return drafts;
  const parsed = parseJson(llmRes.text);
  const raw = (parsed?.drafts ?? null) as Record<string, Record<string, unknown>> | null;
  if (!raw) return drafts;
  for (const it of openItems) {
    const d = raw[it.id];
    if (!d) continue;
    const verdict =
      typeof d.verdict === "string" && VERDICTS.has(d.verdict) ? (d.verdict as ItemDraft["verdict"]) : null;
    if (!verdict) continue; // 근거·판정 없는 항목은 초안도 없다
    const srcIdx = typeof d.source_index === "number" ? Math.floor(d.source_index) - 1 : -1;
    const sources = evidence.get(it.id) ?? [];
    const src = srcIdx >= 0 && srcIdx < sources.length ? sources[srcIdx] : (sources[0] ?? null);
    drafts[it.id] = {
      verdict,
      rationale: typeof d.rationale === "string" ? d.rationale.trim().slice(0, 300) : "",
      source_url: src?.url ?? null,
    };
  }
  return drafts;
}

export async function POST(request: Request, { params }: { params: Promise<{ oppId: string; targetId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Judgement-draft generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId, targetId } = await params;
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db }));
  const opp = db
    .query("SELECT id, name, target_universe_json, capability_gap_json FROM opportunity WHERE id = ?")
    .get(oppId) as
    | { id: string; name: string; target_universe_json: string | null; capability_gap_json: string | null }
    | undefined;
  if (!opp) return notFound();
  const target = db
    .query(
      `SELECT bt.id, bt.company_name, bt.screening_json,
         COALESCE(
           (SELECT mc.id FROM md_company mc WHERE bt.dart_corp_code IS NOT NULL AND mc.dart_corp_code = bt.dart_corp_code),
           (SELECT mc.id FROM md_company mc WHERE mc.name_ko = bt.company_name)
         ) AS company_id
       FROM brownfield_target bt WHERE bt.id = ? AND bt.opportunity_id = ?`,
    )
    .get(targetId, oppId) as
    | { id: string; company_name: string; screening_json: string | null; company_id: string | null }
    | undefined;
  if (!target) return notFound();
  // N2 (owner decision 2026-11-17): S6 writes presuppose a selected opportunity.
  const selectionDenied = notSelectedResponse(db, oppId);
  if (selectionDenied) return selectionDenied;

  const items = screeningItemsForLocale(outputLocale);
  if (items.length === 0) return notFound();
  // 이미 사람이 판정한 항목은 초안 대상에서 제외한다 — 초안은 미판정만 채운다.
  const saved = target.screening_json ? (JSON.parse(target.screening_json) as Record<string, string>) : {};
  const openItems = items.filter((it) => {
    const st = saved[it.id];
    return !st || st === "pending";
  });
  if (openItems.length === 0) {
    return ok(
      {
        source: "synthesis",
        provider: "deterministic",
        note: stageText(outputLocale, "s7", "screening.note.all_judged"),
        drafts: {},
        manifest: [],
      },
      200,
      { nothing_to_draft: true },
    );
  }

  // ── 기확보 정보 블록 (사용자 결정 2026-09-16 — 재수집하지 않고 그대로 쓴다) ──
  // 1) DART 재무 facts 5개년 요약, 2) 회사 AI 프로파일, 3) 최근 3년 공시 제목.
  const company = target.company_id
    ? (db.query("SELECT name_ko, dart_corp_code FROM md_company WHERE id = ?").get(target.company_id) as
        | { name_ko: string; dart_corp_code: string | null }
        | undefined)
    : undefined;

  let financialBlock = "None — no synced DART financial facts.";
  let financialAvailable = false;
  if (target.company_id) {
    try {
      const facts = getCompanyFinancialFacts(db, target.company_id);
      const analysis = deriveFinancialAnalysis({
        corpCode: facts.company.dart_corp_code ?? "",
        found: facts.rows.length > 0,
        items: factRowsToDartItems(facts.rows),
        yearly: [],
      } as Parameters<typeof deriveFinancialAnalysis>[0]);
      if (analysis.available && analysis.years.length > 0) {
        financialAvailable = true;
        const seriesLines = analysis.series.map((s) => {
          const pts = s.points.filter((p) => p.value != null).map((p) => `${p.year} ${p.value}`);
          return `  ${s.label}: ${pts.length > 0 ? pts.join(" -> ") : "no data"}`;
        });
        const ratioLines = analysis.ratios.slice(-3).map((r) => {
          const parts = [
            r.operatingMargin != null ? `operating margin ${r.operatingMargin}%` : null,
            r.netMargin != null ? `net margin ${r.netMargin}%` : null,
            r.debtRatio != null ? `debt ratio ${r.debtRatio}%` : null,
          ].filter(Boolean);
          return `  ${r.year}: ${parts.join(", ") || "—"}`;
        });
        financialBlock = `Year range ${analysis.years[0]}–${analysis.years[analysis.years.length - 1]}\n${[...seriesLines, ...ratioLines].join("\n")}`;
      }
    } catch {
      // 재무 facts 부재는 치명적이지 않다 — 나머지 근거로 계속한다.
    }
  }

  const profile = target.company_id ? loadLatestProfile(db, { kind: "company", id: target.company_id }) : null;
  // ADR-0142 — 확정 경쟁사 레지스트리 우선 (미확정 payload 제안은 표기 후 폴백)
  const confirmedCompetitors = target.company_id
    ? listConfirmedCompetitors(db, { kind: "company", id: target.company_id })
    : [];

  // 기확보 근거 4 — 기회의 목표 시장 정의(지역 기준)·S3 필요 역량(갭)·후보 기술
  // 평가 판정. t-03(지역)/t-05(역량 적합성)/t-07(역량 보완성)의 판정 앵커다
  // (사용자 질의, 2026-09-16 — 판정 관점을 기회 자체의 기준에 고정).
  let universeBlock = "None — the target market definition is not set yet.";
  if (opp?.target_universe_json) {
    try {
      const u = JSON.parse(opp.target_universe_json) as { definition?: string; criteria?: string[]; scope?: string };
      const lines = [
        u.definition ? `Definition: ${u.definition}` : null,
        Array.isArray(u.criteria) && u.criteria.length > 0 ? `Criteria: ${u.criteria.join(" · ")}` : null,
        u.scope ? `Scope: ${u.scope}` : null,
      ].filter(Boolean);
      if (lines.length > 0) universeBlock = lines.join("\n");
    } catch {
      /* 깨진 JSON은 무시 */
    }
  }

  let gapBlock = "None — the S3 required-capability (gap) register is empty.";
  if (opp?.capability_gap_json) {
    try {
      const rows = parseGapRegister(opp.capability_gap_json).rows.filter((r) => r.capability);
      if (rows.length > 0) {
        gapBlock = rows
          .map(
            (r) =>
              `  - ${r.capability}${r.requiredLevel ? ` (required level: ${r.requiredLevel})` : ""}${r.held?.status ? ` — held internally: ${HELD_STATUS_EN[r.held.status] ?? r.held.status}` : ""}`,
          )
          .join("\n");
      }
    } catch {
      /* 깨진 JSON은 무시 */
    }
  }

  const techEval = targetEvalStates(oppId, targetId, auth.auth.userId)
    .filter((it) => it.category === "technical")
    .map(
      (it) =>
        `  - ${it.label}: ${it.state ? `${it.state.status}${it.state.note ? ` (${it.state.note})` : ""}` : "unjudged"}`,
    );
  const techEvalBlock =
    techEval.length > 0
      ? `Candidate technical evaluation verdicts (ADR-0139, human-confirmed):\n${techEval.join("\n")}`
      : "None — the candidate technical evaluation is not judged yet.";

  let disclosureTitles: string[] = [];
  if (company?.dart_corp_code) {
    try {
      const disc = await searchDisclosures(company.dart_corp_code, "recent", 12, 36);
      disclosureTitles = disc.disclosures.slice(0, 10).map((d) => `${d.rcept_dt} ${d.report_nm}`);
    } catch {
      // 공시 조회 실패는 치명적이지 않다.
    }
  }

  const securedBlock = [
    "== Secured information (already collected data — no need to re-search) ==",
    `Target market definition (opportunity: ${opp?.name ?? oppId}) — t-03 region fit judges whether the candidate's business base matches the region criterion of this definition, and regional support or incentives are referenced only as supporting evidence:`,
    universeBlock,
    "",
    "S3 required capabilities (capability gap register) — the judgement criterion for t-05 capability fit and t-07 capability complementarity:",
    gapBlock,
    "",
    "Candidate technical evaluation verdicts — direct evidence for t-05 and t-07:",
    techEvalBlock,
    "",
    "DART financial facts (5 years):",
    financialBlock,
    "",
    "Company AI profile:",
    profileEvidenceBlock(profile, confirmedCompetitors),
    "",
    disclosureTitles.length > 0
      ? `Recent disclosure titles (3 years):\n${disclosureTitles.map((t) => `  - ${t}`).join("\n")}`
      : "Recent disclosure titles: none",
  ].join("\n");

  // ── 웹검색 근거 확보 — 기확보 재무로 판정 가능한 t-08(재무적 매력도)은
  // 검색하지 않는다(사용자 결정 2026-09-16). 검색어는 항목 문장 앞 40자가
  // 아니라 "회사명 + 항목 짧은 라벨"(+ 보조 절)로 만든다 — 문장 원문 쿼리는
  // 결과가 거의 없어 제안 누락의 주원인이었다(사용자 리포트, 2026-09-16).
  const securedItems = new Set<string>();
  const evidence = new Map<string, WebSource[]>();
  if (financialAvailable) {
    for (const it of openItems) {
      if (it.id === "t-08") {
        securedItems.add(it.id);
        evidence.set(it.id, [
          {
            title: "DART financial facts (5 years, secured data)",
            url: company?.dart_corp_code
              ? `https://dart.fss.or.kr/dsab007/main.do?corpCode=${company.dart_corp_code}`
              : "https://dart.fss.or.kr",
            snippet: financialBlock,
          },
        ]);
      }
    }
  }
  const searchItems = openItems.filter((it) => !securedItems.has(it.id));
  const manifest: string[] = [];
  if (searchItems.length > 0 && isWebResearchConfigured()) {
    for (const it of searchItems) {
      // 충분한 검색(사용자 리포트, 2026-09-16) — 항목당 3개 쿼리 변형 × 항목당
      // 최대 5건. 짧은 라벨은 재현율, 보조 절·본문 키워드는 정밀도를 보완한다.
      const shortLabel = it.text.split(" — ")[0].trim();
      const subParts = (it.text.split(" — ")[1] ?? "")
        .split(/[.,;·]/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 6);
      const queries = [
        `${target.company_name} ${shortLabel}`,
        subParts[0] ? `${target.company_name} ${subParts[0].slice(0, 30)}` : null,
        subParts[1] ? `${shortLabel} ${subParts[1].slice(0, 25)}` : null,
      ].filter((q): q is string => !!q);
      const sources = await researchSources(queries, 6);
      if (sources.length > 0) {
        evidence.set(it.id, sources);
        manifest.push(`${it.id} — ${it.text}`);
      }
    }
  } else if (searchItems.length > 0) {
    manifest.push(
      `(web search not configured — ${searchItems.map((it) => it.id).join(", ")} judged from secured evidence only)`,
    );
  }
  // 근거가 전혀 없으면(기확보 3종 모두 부재 + 검색 결과 없음) LLM을 호출하지
  // 않는다 — 어떤 판정값도 날조하지 않는다.
  const securedAny = financialAvailable || !!profile || disclosureTitles.length > 0;
  if (evidence.size === 0 && !securedAny) {
    return ok(
      {
        source: "synthesis",
        provider: "deterministic",
        note: stageText(outputLocale, "s7", "screening.note.no_grounding"),
        drafts: {},
        manifest: [],
      },
      200,
      { no_grounding: true },
    );
  }

  // ── LLM 초안 — 근거가 있는 항목만 판정 ──
  const evidenceBlock = [...evidence.entries()]
    .map(
      ([itemId, sources]) =>
        `${itemId}:\n${sources.map((s, i) => `  [${i + 1}] ${s.title}\n  URL: ${s.url}\n  ${s.snippet.slice(0, 200)}`).join("\n")}`,
    )
    .join("\n\n");
  const rendered = renderPrompt("s7.screening_draft.screening", {
    outputLocale,
    params: {
      targetName: target.company_name,
      securedBlock,
      itemsBlock: openItems.map((it) => `${it.id} — ${it.text}`).join("\n"),
      evidenceBlock,
    },
  });
  const llmRes: LlmOrFallback = await completeOrFallback(rendered.messages, () => "", {
    maxTokens: 1800,
    agent: rendered.agent,
  });

  appendAudit(db, {
    actor: auth.auth.userId,
    action: "target_screening.llm_draft",
    target: `${oppId}:${targetId}`,
    now: new Date().toISOString(),
  });

  const drafts = parseScreeningDrafts(
    llmRes,
    evidence,
    openItems.map((it) => ({ id: it.id })),
  );
  // 근거 구분 표시 — 웹검색 근거가 있는 항목은 "web", 기확보 정보만으로 판정된
  // 항목은 "secured"로 구분해 클라이언트가 저장 시 함께 보존하게 한다.
  for (const [itemId, d] of Object.entries(drafts)) {
    drafts[itemId] = { ...d, kind: evidence.has(itemId) && !securedItems.has(itemId) ? "web" : "secured" };
  }
  // 근거 타임라인 — 위원회 추천 검토 실행 기록(0109). 부가 기록이므로 실패해도
  // 응답을 막지 않는다(insertTargetEvidence 내부에서 흡수).
  insertTargetEvidence(db, {
    targetId,
    kind: "screening",
    title: stageText(outputLocale, "s7", "screening.evidence.title", {
      proposed: Object.keys(drafts).length,
      total: openItems.length,
    }),
    detail:
      [
        ...Object.entries(drafts).map(
          ([itemId, d]) =>
            `${itemId} ${stageText(outputLocale, "s7", `screening.verdict.${d.verdict}`)} — ${d.rationale}`,
        ),
        ...(manifest.length > 0
          ? [stageText(outputLocale, "s7", "screening.evidence.collected", { items: manifest.join(" · ") })]
          : []),
      ].join("\n") || null,
    sourceKind: llmRes.source,
    createdBy: auth.auth.userId,
  });
  const unproposed = openItems.length - Object.keys(drafts).length;
  const proposedCount = Object.keys(drafts).length;
  const securedCount = Object.values(drafts).filter((d) => d.kind === "secured").length;
  const webCount = Object.values(drafts).filter((d) => d.kind === "web").length;
  const note =
    proposedCount === 0
      ? stageText(outputLocale, "s7", "screening.note.no_drafts")
      : stageText(outputLocale, "s7", unproposed > 0 ? "screening.note.summary_unproposed" : "screening.note.summary", {
          total: openItems.length,
          proposed: proposedCount,
          secured: securedCount,
          web: webCount,
          unproposed,
        });
  return ok({ source: llmRes.source, provider: llmRes.provider, note, drafts, manifest }, 200, {
    drafted: Object.keys(drafts).length,
  });
}
