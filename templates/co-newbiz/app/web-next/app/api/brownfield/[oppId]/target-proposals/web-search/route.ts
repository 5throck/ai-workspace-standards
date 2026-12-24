// POST /api/brownfield/[oppId]/target-proposals/web-search — S6 Long List 후보
// 웹검색 제안 (ADR-0118 계약). ADR-0118 §5가 "실검색 근거 필요"로 미뤄뒀던 기능:
// lib/web-research.ts(Tavily)로 실제 검색 근거를 먼저 확보한 뒤 LLM이 그
// 근거에 등장하는 회사만 후보로 제안한다. 근거 없는 회사명은 절대 반환하지 않는다.
// 실검색을 아예 쓸 수 없을 때(TAVILY_API_KEY 미설정 또는 쿼터 초과 HTTP 432)는
// llmKnowledgeFallback으로 LLM 자체 지식 제안(source: llm_knowledge, 항상
// "미검증" 라벨 부착)으로 대체하고, 그 LLM 호출마저 실패하거나 검색은 됐지만
// 근거가 0건이면 결정론 md_company 후보로 폴백(source: synthesis).
// 저장은 없다 — 사람이 "Long List에 등록"을 눌러야 brownfield_target 행이
// 생긴다(기존 POST .../target-proposals 경로 재사용, discovery_source=
// web_proposal로 기록).
import { directionHints, directionQueries } from "../../../../../../lib/universe-direction-discovery.ts";
import type { StoredDirection } from "../../../../../../lib/universe-direction.ts";
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../../lib/envelope.ts";
import { canonicalCompanyName } from "../../../../../../lib/company-name.ts";
import { searchCorpCodes } from "../../../../../../lib/dart-client.ts";
import { completeOrFallback, type LlmOrFallback } from "../../../../../../lib/llm.ts";
import {
  isWebResearchConfigured,
  researchSourcesDetailed,
  type WebSource,
} from "../../../../../../lib/web-research.ts";
import { playwrightSearch } from "../../../../../../lib/playwright-search.ts";
import { companyKey, isSimilar } from "../../../../../../lib/name-similarity.ts";
import { reliabilityForSource } from "../../../../../../lib/dd-checklist-tailor.ts";
import { renderPrompt } from "../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../../lib/stage-prose.ts";
import { defaultLocale, type Locale } from "../../../../../../i18n/config.ts";
import { parseGapRegister } from "../../../../../../lib/capability-gap.ts";
import {
  ignoredProposalRawNames,
  proposalIgnoreCounts,
  suppressedProposalKeys,
} from "../../../../../../lib/brownfield-proposal-ignore.ts";

interface UniverseShape {
  definition?: string;
  criteria?: string[];
  scope?: string | null;
  /** DEC-20261111-05 (design §5.1) — additive, type completeness only; the
   * seeding logic consumes definition context, not this field. */
  financial_criteria?: string;
  min_long_list?: number;
  /** S6 evaluation-target direction (additive): prioritised types steer discovery, excluded ones are not proposed. */
  direction?: Partial<StoredDirection> | null;
}

interface Suggestion {
  company_name: string;
  /** design 2026-11-11 §4.1 — OPTIONAL model-supplied DART-registered name
   *  (never the 8-digit code: names are cache-verifiable, codes are not).
   *  Passed through by normalize when present as a string, dropped otherwise. */
  dart_corp_name?: string;
  /** design 2026-11-11 §4.2 — attached SERVER-SIDE by enrichSuggestions on an
   *  exact-unique cache hit; never model-supplied (synthesisFallback rows carry
   *  it from md_company directly). */
  dart_corp_code?: string | null;
  rationale: string;
  sources: Array<{ title: string; url: string; snippet: string }>;
  reliability: "A" | "B" | "C";
  /** design 2026-11-13-proposal-ignore-suppression §3.4 — count chip payload,
   *  additive optional. 1 when the suggestion's company key has exactly one
   *  ignore event (keys with >=2 never reach the response — the suppression
   *  filter dropped them); absent at 0. The chip makes the second ignore
   *  deliberate. */
  ignore_count?: number;
}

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

/** 무시 1회 칩 페이로드 — 키별 무시 횟수가 정확히 1인 제안에만 ignore_count: 1을
 *  붙인다(0이면 필드 없음, 2 이상은 억제 필터가 이미 걸러 응답에 도달하지 않는다).
 *  추가 쿼리 없음 — 억제 로딩과 같은 스캔에서 온 counts 맵을 재사용한다. */
function withIgnoreCounts<T extends Suggestion>(suggestions: T[], counts: Map<string, number>): T[] {
  return suggestions.map((s) => {
    const n = counts.get(companyKey(s.company_name));
    return n === 1 ? { ...s, ignore_count: 1 } : s;
  });
}

/** 폴백 — 기업 마스터 산업명 매칭(결정론). 근거 없는 이름을 만들지 않는다.
 *  design 2026-11-13 §3.4/§3.6 — 기존 등록분 필터는 정확 문자열 includes에서
 *  companyKey 집합 비교로 굳혀진다(법인형 변주가 더 이상 필터를 못 뚫는다), 그리고
 *  임계값 이상 무시된 키는 여기서도 제안되지 않는다. */
function synthesisFallback(
  db: ReturnType<typeof getDb>,
  actor: string,
  opp: { id: string; market_scope: string | null },
  existingNames: string[],
  note: string,
  suppressed: Set<string> = new Set(),
  ignoreCounts: Map<string, number> = new Map(),
  outputLocale: Locale = defaultLocale,
) {
  const existingKeys = new Set(existingNames.map(companyKey));
  const root = opp.market_scope ? opp.market_scope.replace(/ 제조| 업| 서비스| 산업| 시장/g, "").slice(0, 2) : null;
  const rows = root
    ? (
        db
          .query("SELECT id, name_ko, dart_corp_code FROM md_company WHERE name_ko LIKE ? ORDER BY name_ko LIMIT 20")
          .all(`%${root}%`) as Array<{ id: string; name_ko: string; dart_corp_code: string | null }>
      ).filter((c) => !existingKeys.has(companyKey(c.name_ko)) && !suppressed.has(companyKey(c.name_ko)))
    : [];
  const suggestions = withIgnoreCounts(
    rows.map((s) => ({
      company_name: s.name_ko,
      dart_corp_code: s.dart_corp_code,
      rationale: stageText(outputLocale, "s6", "web_search.fallback.rationale"),
      sources: [] as Suggestion["sources"],
      reliability: "C" as const,
    })),
    ignoreCounts,
  );
  appendAudit(db, { actor, action: "target_proposal.web_search", target: opp.id, now: new Date().toISOString() });
  return ok({ source: "synthesis", provider: "deterministic", note, query_count: 0, suggestions }, 200, {
    proposals: suggestions.length,
  });
}

/** 폴백 — 실검색을 쓸 수 없을 때(TAVILY_API_KEY 미설정, 또는 Tavily 쿼터 초과
 * HTTP 432) 공용으로 쓴다. 실검색 근거가 없으므로 ADR-0118의 "근거 인용 필수"
 * 원칙은 적용할 수 없다 — 대신 LLM 자체 지식으로 제안하되 source_indices 없이
 * "미검증" 라벨을 강제로 붙여 결정론 폴백과 구분한다. 사람이 Long List 등록
 * 전 반드시 별도 검증해야 함을 note로 명시한다. suppressed/ignoredNames는
 * design 2026-11-13 §3.4 — 무시된 후보는 프롬프트 힌트(어드바이저리)와 추출 후
 * 하드 필터(규범) 양쪽에서 걸린다. */
async function llmKnowledgeFallback(
  db: ReturnType<typeof getDb>,
  actor: string,
  opp: { id: string; name: string; market_scope: string | null },
  universe: UniverseShape,
  requiredCapabilities: string[],
  existingNames: string[],
  oppId: string,
  reasonCode: "quota_exceeded" | "unconfigured",
  suppressed: Set<string> = new Set(),
  ignoredNames: string[] = [],
  ignoreCounts: Map<string, number> = new Map(),
  outputLocale: Locale = defaultLocale,
) {
  const rendered = renderPrompt("s6.target_proposal_web_search.knowledge", {
    outputLocale,
    params: {
      ...basePromptParams(opp, universe, requiredCapabilities, existingNames, ignoredNames),
      requiresCapability: requiredCapabilities.length > 0,
    },
  });
  const llmRes: LlmOrFallback = await completeOrFallback(rendered.messages, () => "", {
    maxTokens: 1200,
    agent: rendered.agent,
  });
  const reason = stageText(outputLocale, "s6", `web_search.reason.${reasonCode}`);
  if (llmRes.source !== "llm") {
    return synthesisFallback(
      db,
      actor,
      opp,
      existingNames,
      stageText(outputLocale, "s6", "web_search.note.synthesis_failed", { reason }),
      suppressed,
      ignoreCounts,
      outputLocale,
    );
  }
  const suggestions = withIgnoreCounts(
    normalizeLlmKnowledgeSuggestions(
      llmRes,
      existingNames,
      suppressed,
      stageText(outputLocale, "s6", "web_search.unverified_prefix"),
    ),
    ignoreCounts,
  );
  appendAudit(db, {
    actor,
    action: "target_proposal.web_search_llm_knowledge",
    target: opp.id,
    now: new Date().toISOString(),
  });
  return ok(
    {
      source: "llm_knowledge",
      provider: llmRes.provider,
      note: stageText(outputLocale, "s6", "web_search.note.knowledge_unverified", { reason }),
      query_count: 0,
      suggestions,
    },
    200,
    { proposals: suggestions.length },
  );
}

/** 테스트 가능성을 위해 export — 프롬프트 출력 계약(순수 함수). buildPrompt와
 * 같은 무시 이력 블록 계약(§3.4)을 공유한다. */
export function basePromptParams(
  opp: { name: string; market_scope: string | null },
  universe: UniverseShape,
  requiredCapabilities: string[],
  existingNames: string[],
  ignoredNames: string[] = [],
): Record<string, string | number | boolean> {
  const hints = directionHints(universe);
  const hasDirection = !!(hints.valueChain || hints.priorities.length > 0 || hints.excludes.length > 0);
  const line = (x: { type: string; why: string }) => `- ${x.type}${x.why ? ` (${x.why})` : ""}`;
  return {
    oppName: opp.name,
    hasMarketScope: !!opp.market_scope,
    marketScope: opp.market_scope ?? "",
    hasDefinition: !!universe.definition,
    definition: universe.definition ?? "",
    hasCapabilities: requiredCapabilities.length > 0,
    capabilities: requiredCapabilities.join(" · "),
    hasCriteria: !!universe.criteria?.length,
    criteria: (universe.criteria ?? []).join(" · "),
    hasDirection,
    hasValueChain: !!hints.valueChain,
    valueChain: hints.valueChain,
    hasPriority: hints.priorities.length > 0,
    priorityLines: hints.priorities.map(line).join("\n"),
    hasExclude: hints.excludes.length > 0,
    excludeLines: hints.excludes.map(line).join("\n"),
    existingNames: existingNames.length ? existingNames.map((n) => `- ${n}`).join("\n") : "(none)",
    hasIgnored: ignoredNames.length > 0,
    ignoredNames: ignoredNames.map((n) => `- ${n}`).join("\n"),
  };
}

export function buildKnowledgePrompt(
  opp: { name: string; market_scope: string | null },
  universe: UniverseShape,
  requiredCapabilities: string[],
  existingNames: string[],
  ignoredNames: string[] = [],
  outputLocale: Locale = defaultLocale,
): string {
  const rendered = renderPrompt("s6.target_proposal_web_search.knowledge", {
    outputLocale,
    params: {
      ...basePromptParams(opp, universe, requiredCapabilities, existingNames, ignoredNames),
      requiresCapability: requiredCapabilities.length > 0,
    },
  });
  return rendered.messages[1]?.content ?? "";
}

/** 테스트 가능성을 위해 export — llmKnowledgeFallback의 LLM 응답 정규화(순수 함수).
 * 실검색 근거가 없으므로 sources는 항상 빈 배열, reliability는 항상 "C"(미검증) —
 * normalizeLlmSuggestions와 달리 source_indices를 요구하지 않는다. suppressed에는
 * 임계값 이상 무시된 회사 키가 담긴다 — 정확 키 일치로 폐기한다(design §3.4). */
export function normalizeLlmKnowledgeSuggestions(
  llmRes: LlmOrFallback,
  existingNames: string[],
  suppressed: Set<string> = new Set(),
  unverifiedPrefix: string = stageText(defaultLocale, "s6", "web_search.unverified_prefix"),
): Suggestion[] {
  if (llmRes.source !== "llm") return [];
  const parsed = parseJson(llmRes.text);
  const candidates = parsed?.candidates;
  const raw = Array.isArray(candidates) ? (candidates as Array<Record<string, unknown>>) : [];
  const out: Suggestion[] = [];
  const seen = [...existingNames];
  for (const c of raw) {
    const name = typeof c.company_name === "string" ? c.company_name.trim().slice(0, 120) : "";
    if (!name || suppressed.has(companyKey(name)) || isSimilar(name, seen)) continue;
    const rationaleRaw = typeof c.rationale === "string" ? c.rationale.trim().slice(0, 560) : "";
    const rationale = `${unverifiedPrefix}${rationaleRaw}`.slice(0, 600);
    out.push({ company_name: name, rationale, sources: [], reliability: "C" });
    seen.push(name);
    if (out.length >= 3) break;
  }
  return out;
}

export async function POST(request: Request, { params }: { params: Promise<{ oppId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Web-search proposal generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId } = await params;
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db }));
  const opp = db
    .query("SELECT id, name, market_scope, target_universe_json, capability_gap_json FROM opportunity WHERE id = ?")
    .get(oppId) as
    | {
        id: string;
        name: string;
        market_scope: string | null;
        target_universe_json: string | null;
        capability_gap_json: string | null;
      }
    | undefined;
  if (!opp) return notFound();

  let universe: UniverseShape = {};
  try {
    universe = opp.target_universe_json ? (JSON.parse(opp.target_universe_json) as UniverseShape) : {};
  } catch {
    // 미정의 유니버스로도 제안은 가능 — 근거가 얇아질 뿐이다.
  }
  // S3 필요 역량(capability_gap_json) — 미보유/부분 충족 역량을 우선 반영해
  // "결정된 기회가 실제로 필요로 하는 역량"을 갖춘 후보를 찾도록 한다.
  const requiredCapabilities = parseGapRegister(opp.capability_gap_json)
    .rows.filter((r) => r.held.status !== "leading" && r.held.status !== "average")
    .map((r) => r.capability);
  const existingNames = (
    db.query("SELECT company_name FROM brownfield_target WHERE opportunity_id = ?").all(oppId) as Array<{
      company_name: string;
    }>
  ).map((e) => e.company_name);
  // design 2026-11-13-proposal-ignore-suppression §3.4 — 억제 집합(임계값 이상
  // 무시된 키), 칩 페이로드용 키별 횟수, 프롬프트 힌트용 무시된 원문 이름. 세
  // 로더 모두 같은 opportunity 스코프 — opportunity B의 무시는 여기에 못 들어온다.
  const suppressed = suppressedProposalKeys(db, oppId);
  const ignoreCounts = proposalIgnoreCounts(db, oppId);
  const ignoredNames = ignoredProposalRawNames(db, oppId);

  // 1) 실검색 근거 확보 — 검색 미설정이면 Playwright headless 폴백, 그래도
  // 안 되면 LLM 자체 지식 폴백(미검증 라벨).
  const queries = buildQueries(opp, universe, requiredCapabilities);
  let searchNote: string | null = null;
  let sources: WebSource[] = [];
  let environmentFailure = false;
  if (isWebResearchConfigured()) {
    const tavily = await researchSourcesDetailed(queries, 10);
    sources = tavily.sources;
    if (sources.length === 0 && tavily.quotaExceeded) {
      // Tavily 쿼터 초과(HTTP 432) — Playwright headless(시스템 Chrome)로
      // 실검색 근거를 다시 확보한다(2026-09-15 사용자 요청). 성공하면
      // 미검증 폴백이 아니라 정상 근거 기반 경로를 그대로 탄다.
      const headless = await playwrightSearch(queries, 10);
      if (headless.length > 0) {
        sources = headless;
        searchNote = stageText(outputLocale, "s6", "web_search.note.playwright_quota");
      } else {
        environmentFailure = true;
      }
    }
  } else {
    // TAVILY_API_KEY 미설정 — Playwright headless 검색을 1차 수단으로 쓴다.
    sources = await playwrightSearch(queries, 10);
    if (sources.length > 0) {
      searchNote = stageText(outputLocale, "s6", "web_search.note.playwright_unconfigured");
    } else {
      environmentFailure = true;
    }
  }
  if (sources.length === 0) {
    // 근거를 전혀 확보하지 못했다 — 쿼터 초과/미설정 등 환경 문제이면 LLM 자체
    // 지식 폴백(미검증 라벨), 단순 0건이면 ADR-0118 원칙대로 결정론 폴백을 유지한다.
    if (environmentFailure) {
      return llmKnowledgeFallback(
        db,
        auth.auth.userId,
        opp,
        universe,
        requiredCapabilities,
        existingNames,
        oppId,
        isWebResearchConfigured() ? "quota_exceeded" : "unconfigured",
        suppressed,
        ignoredNames,
        ignoreCounts,
        outputLocale,
      );
    }
    return synthesisFallback(
      db,
      auth.auth.userId,
      opp,
      existingNames,
      stageText(outputLocale, "s6", "web_search.note.no_results"),
      suppressed,
      ignoreCounts,
      outputLocale,
    );
  }

  // 2) LLM이 검색 근거에 등장하는 회사만 제안하게 한다.
  const renderedPrompt = renderPrompt("s6.target_proposal_web_search.web", {
    outputLocale,
    params: {
      ...basePromptParams(opp, universe, requiredCapabilities, existingNames, ignoredNames),
      requiresCapability: requiredCapabilities.length > 0,
      sourceBlock: sources.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${s.snippet.slice(0, 300)}`).join("\n"),
    },
  });
  const llmRes: LlmOrFallback = await completeOrFallback(renderedPrompt.messages, () => "", {
    maxTokens: 1600,
    agent: renderedPrompt.agent,
  });

  const suggestions = await enrichSuggestions(
    withIgnoreCounts(normalizeLlmSuggestions(llmRes, sources, existingNames, suppressed), ignoreCounts),
  );
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "target_proposal.web_search",
    target: oppId,
    now: new Date().toISOString(),
  });
  return ok(
    {
      source: llmRes.source,
      provider: llmRes.provider,
      note:
        llmRes.source === "synthesis"
          ? stageText(outputLocale, "s6", "web_search.note.llm_failed_fallback")
          : searchNote,
      query_count: queries.length,
      suggestions,
    },
    200,
    { proposals: suggestions.length },
  );
}

/** 테스트 가능성을 위해 export — 순수 함수(네트워크·DB 없음).
 * opp.name(Brownfield로 결정된 구체 기회)을 검색 앵커로 쓰고, market_scope는
 * 보조 앵커로만 더한다 — market_scope 단독은 산업 전체로 검색이 흐려진다.
 * requiredCapabilities(S3 필요 역량, 미보유/부분 충족)를 반영해 그 역량을
 * 실제로 갖춘 후보를 우선 찾도록 한다. */
export function buildQueries(
  opp: { name: string; market_scope: string | null },
  universe: UniverseShape,
  requiredCapabilities: string[],
): string[] {
  const base = opp.name?.trim() || opp.market_scope?.trim();
  if (!base) return [];
  const q: string[] = [`${base} 사업 주요 기업`, ...directionQueries(base, directionHints(universe))];
  if (opp.market_scope && opp.market_scope.trim() !== base) q.push(`${opp.market_scope.trim()} 시장 주요 기업 점유율`);
  if (universe.definition) q.push(`${base} ${universe.definition.slice(0, 40)} 대표 기업`);
  if (universe.criteria?.length) q.push(`${base} ${universe.criteria.slice(0, 3).join(" ")} 기업`);
  if (requiredCapabilities.length) q.push(`${base} ${requiredCapabilities.slice(0, 3).join(" ")} 보유 기업`);
  return q.slice(0, 5);
}

/** 테스트 가능성을 위해 export — 프롬프트 출력 계약(순수 함수).
 * dart_corp_name은 선택 필드로만 요구한다(§4.1 — 코드는 절대 요구하지 않는다).
 * ignoredNames(design 2026-11-13 §3.4)는 무시 이력 블록(재제안 금지)을 추가하는
 * 어드바이저리 힌트다 — 이력이 없으면 블록 자체가 없다. */
export function buildPrompt(
  opp: { name: string; market_scope: string | null },
  universe: UniverseShape,
  requiredCapabilities: string[],
  existingNames: string[],
  sources: WebSource[],
  ignoredNames: string[] = [],
  outputLocale: Locale = defaultLocale,
): string {
  const rendered = renderPrompt("s6.target_proposal_web_search.web", {
    outputLocale,
    params: {
      ...basePromptParams(opp, universe, requiredCapabilities, existingNames, ignoredNames),
      requiresCapability: requiredCapabilities.length > 0,
      sourceBlock: sources.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${s.snippet.slice(0, 300)}`).join("\n"),
    },
  });
  return rendered.messages[1]?.content ?? "";
}

/** 테스트 가능성을 위해 export — LLM 응답 화이트리스트 정규화(순수 함수).
 * 근거 인용(source_indices) 없는 후보는 폐기하고, 기존 후보와 유사한 이름도
 * 제거하며, 최대 5건으로 제한한다. dart_corp_name(§4.1, 선택)은 문자열일 때만
 * 통과시키고 그 외 타입은 폐기한다 — 모델이 줄 수 있는 것은 이름뿐이다.
 * suppressed(design 2026-11-13 §3.4)에는 임계값 이상 무시된 회사 키가 담긴다 —
 * 정확 키 일치로 폐기한다(퍼지 없음; 프롬프트 힌트가 놓친 이름의 최후 방어선). */
export function normalizeLlmSuggestions(
  llmRes: LlmOrFallback,
  sources: WebSource[],
  existingNames: string[],
  suppressed: Set<string> = new Set(),
): Suggestion[] {
  if (llmRes.source !== "llm") return [];
  const parsed = parseJson(llmRes.text);
  const candidates = parsed?.candidates;
  const raw = Array.isArray(candidates) ? (candidates as Array<Record<string, unknown>>) : [];
  const out: Suggestion[] = [];
  const seen = [...existingNames];
  for (const c of raw) {
    const name = typeof c.company_name === "string" ? c.company_name.trim().slice(0, 120) : "";
    if (!name || suppressed.has(companyKey(name)) || isSimilar(name, seen)) continue;
    const rationale = typeof c.rationale === "string" ? c.rationale.trim().slice(0, 600) : "";
    const idx = Array.isArray(c.source_indices)
      ? (c.source_indices as unknown[])
          .map((v) => (typeof v === "number" ? Math.floor(v) - 1 : -1))
          .filter((v) => v >= 0 && v < sources.length)
      : [];
    // 근거 인용 없는 후보는 폐기 — 근거 없는 이름은 날조로 간주한다(ADR-0118).
    if (idx.length === 0) continue;
    const cited = idx.map((i) => ({ title: sources[i].title, url: sources[i].url, snippet: sources[i].snippet }));
    const dartCorpName =
      typeof c.dart_corp_name === "string" ? c.dart_corp_name.trim().slice(0, 120) || undefined : undefined;
    out.push({
      ...(dartCorpName ? { dart_corp_name: dartCorpName } : {}),
      company_name: name,
      rationale,
      sources: cited,
      reliability: reliabilityForSource(cited[0].url),
    });
    seen.push(name);
    if (out.length >= 5) break;
  }
  return out;
}

/** D2 부착 규칙(design 2026-11-11 §4.2) — 캐시 검색 결과에 corp_name === q 인
 *  행이 정확히 하나일 때만 dart_corp_code를 붙인다. 0건·다수(예: `태웅` 5건)·
 *  오류 어느 쪽이든 아무것도 붙이지 않는다. company_name으로 못 찾고 모델이
 *  dart_corp_name을 줬으면 같은 규칙을 그 정규화된 이름으로 1회 반복한다.
 *  부착 코드는 항상 결정론 캐시의 exact-unique 결과 — 모델 출력도 퍼지 히트도
 *  아니다. search는 주입 가능(테스트 시임); 실패해도 응답은 절대 실패하지
 *  않는다(best-effort 계약). */
export async function enrichSuggestions(
  suggestions: Suggestion[],
  search: (q: string, limit?: number) => Promise<Array<{ corp_name: string; corp_code: string }>> = searchCorpCodes,
): Promise<Suggestion[]> {
  const attach = async (q: string): Promise<string | null> => {
    try {
      const rows = await search(q, 8);
      const exact = rows.filter((r) => r.corp_name === q);
      return exact.length === 1 ? exact[0].corp_code : null;
    } catch {
      return null; // enrichment failure NEVER fails the response
    }
  };
  const out: Suggestion[] = [];
  for (const s of suggestions) {
    let code = await attach(canonicalCompanyName(s.company_name));
    if (!code && s.dart_corp_name) {
      code = await attach(canonicalCompanyName(s.dart_corp_name));
    }
    out.push(code ? { ...s, dart_corp_code: code } : s);
  }
  return out;
}
