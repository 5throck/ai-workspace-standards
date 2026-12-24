// POST /api/brownfield/[oppId]/universe-criteria-draft — S6 Target Universe
// 선정 기준 LLM 초안 (ADR-0118 계약). 입력 매니페스트는 flow.spec S6 선언
// 입력으로 한정한다: S1 시장분석(해당 산업의 최근 완료 버전), S3 필요 역량
// (opportunity.capability_gap_json, flow.spec v2.4.0), 현재 Long List 현황.
// 저장은 없다 — "적용"은 UniverseForm 입력만 채우고 Universe 저장(사람 클릭)으로
// 확정된다. S1·S3 근거가 전혀 없으면 LLM을 호출하지 않고 제안을 보류한다 —
// 근거 없는 기준을 날조하지 않는다.
//
// Design 2026-11-17-s6-universe-direction-review (prompt @3): the draft is a
// structured evaluation-target direction. The model sees ONLY a numbered
// evidence catalog (E1..En) and cites ids; the server clamps, checks
// citations, traces numbers per field, and composes the market support line
// (lib/universe-direction.ts). `criteria` stays one release as a projection.
//
// DEC-20261111-05 (design 2026-11-11-s6-universe-viability-criteria §3–§4):
// ① S1은 opportunity.sizing_version_id 고정 버전 우선 해석 사슬(pinned →
//   industry FK → name fallback FK 자기배제 → honest unset)을 따른다 —
//   market_scope 명칭 매칭이 이름만 같은 다른 산업 행을 골라 낡은 앵커를
//   인용하던 결함($38.66B vs $39.88B)을 고친다.
// ② 페이로드가 S1 선언 구조(세그먼트·지역·가치사슬 위치·정성 요인·단계별
//   재무)와 S3 전체 행(필요수준·보유·필요성·requiredNote 무손실)을 싣는다.
// ③ 출력 스키마에 viability(수익성·지속가능성 조건)가 생기고, 근거가 없으면
//   `검증 필요` + 필요 데이터 명시가 정직한 형태다. 응답 봉투는 프롬프트
//   버전 상수와 S1 근원(provenance)을 항상 실어 돌려준다(감사 행에 메타
//   컬럼이 없어 API 응답이 버전 운반체다).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, type LlmOrFallback } from "../../../../../lib/llm.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../lib/stage-prose.ts";
import { trackConflictResponse } from "../../../../../lib/route-track-guard.ts";
import {
  buildDraftProvenance,
  buildUniverseEvidenceCatalog,
  readStageFinancials,
  resolveUniverseS1,
  s1ManifestLine,
  s1StructureLines,
  s1UnsetLabel,
  s3CapabilityLines,
  stalePinFallbackLine,
  stageFinancialsLines,
  type StageFinancialRow,
} from "../../../../../lib/brownfield-universe.ts";
import {
  catalogPromptLines,
  criteriaProjection,
  deterministicDirection,
  directionCounts,
  normalizeDirection,
} from "../../../../../lib/universe-direction.ts";

// MINUTES_PROMPT 패턴의 호출점 버전 상수(lib/committee-chair.ts) — 프롬프트
// 레지스트리는 키별 버전을 추적하지 않으므로 제안 봉투가 버전 정체를 운반한다.
export const UNIVERSE_CRITERIA_PROMPT_VERSION = "s6.universe_criteria_draft@3";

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

export async function POST(request: Request, { params }: { params: Promise<{ oppId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Evaluation-criteria draft generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const opp = db.query("SELECT id, name, market_scope, capability_gap_json FROM opportunity WHERE id = ?").get(oppId) as
    | { id: string; name: string; market_scope: string | null; capability_gap_json: string | null }
    | undefined;
  if (!opp) return notFound();
  // T-20261022-038: the S6 draft suggestion is a brownfield-only surface. The client
  // gates it with TrackGate, but the server must not trust that — a greenfield route
  // decision makes the draft call 409 not_applicable_track before any LLM invocation
  // or audit write (mirror of T-20261022-007's S5 guard). No route decision yet stays
  // usable, same back-compat choice as the S5 route.
  const conflict = trackConflictResponse(
    db,
    oppId,
    "brownfield",
    "The S6 selection-criteria draft is available only for a Brownfield route — this opportunity route is currently Greenfield.",
  );
  if (conflict) return conflict;

  // ── 입력 매니페스트 (이 제안이 본 산출물) ──
  // DEC-20261111-05: pinned-first S1 resolution chain (§4.1).
  const manifest: string[] = [];
  const s1 = resolveUniverseS1(db, oppId);
  let stageFinancialRows: StageFinancialRow[] = [];
  if (s1.row) {
    // S1 identity + grade line, then the S1-declared structure blocks — every
    // line goes into the manifest AND the user message (§4.2).
    const s1Line = s1ManifestLine(s1, outputLocale);
    if (s1Line) manifest.push(s1Line);
    // QA condition 2 (DEC-20261111-05): a set-but-incomplete pin is discarded
    // and the resolution replaced it — say so in the manifest instead of
    // silently falling through (design §4.1 step 1). Inside this branch the
    // resolution is pinned/industry_fk/name_fallback; pinDiscarded is false
    // for "pinned" by construction, so this keys the fall-through exactly.
    if (s1.pinDiscarded) manifest.push(stalePinFallbackLine(outputLocale));
    manifest.push(...s1StructureLines(s1.row.payload, outputLocale));
    // Value-chain stage financials (fact_industry, ADR-0066 plane) — 0 rows
    // emits the honest gap line naming the producing S1 activity (§4.3).
    stageFinancialRows = readStageFinancials(db, s1.row.industry_id);
    manifest.push(...stageFinancialsLines(stageFinancialRows, outputLocale));
  } else {
    // Honest unset — the gate-brief §9.4 labels; no anchor is quoted and the
    // draft may still run on S3 evidence alone.
    manifest.push(s1UnsetLabel(db, oppId, outputLocale));
  }

  let hasCapabilities = false;
  if (opp.capability_gap_json) {
    const { lines, total } = s3CapabilityLines(opp.capability_gap_json, outputLocale);
    if (total > 0) {
      manifest.push(stageText(outputLocale, "s6", "universe.manifest.s3_capabilities"));
      manifest.push(...lines);
      hasCapabilities = true;
    }
  }
  const longListCount = (
    db
      .query("SELECT COUNT(*) c FROM brownfield_target WHERE opportunity_id = ? AND status != 'excluded'")
      .get(oppId) as { c: number }
  ).c;
  manifest.push(stageText(outputLocale, "s6", "universe.manifest.long_list"));
  const existingDefinition = (
    db.query("SELECT target_universe_json FROM opportunity WHERE id = ?").get(oppId) as {
      target_universe_json: string | null;
    }
  ).target_universe_json;

  // S1·S3 근거가 모두 없으면 LLM을 부르지 않는다 — 근거 없는 기준 날조 방지.
  // provenance는 제안된 것이 없다는 뜻으로 null이다 (§4.4).
  if (!s1.row && !hasCapabilities) {
    return ok(
      {
        source: "synthesis",
        provider: "deterministic",
        note: stageText(outputLocale, "s6", "universe.note.no_grounding"),
        criteria: null,
        draft: null,
        manifest,
        prompt_version: UNIVERSE_CRITERIA_PROMPT_VERSION,
        provenance: null,
      },
      200,
      { no_grounding: true },
    );
  }

  // The numbered evidence catalog is the only evidence the model sees (design
  // 2026-11-17 §4.2): `[E3] S1 v7 · {fact} · confidence U`. Sources are server facts.
  const catalog = buildUniverseEvidenceCatalog(s1, stageFinancialRows, opp.capability_gap_json);
  const rendered = renderPrompt("s6.universe_criteria_draft", {
    outputLocale,
    params: {
      oppName: opp.name,
      catalogLines: catalogPromptLines(catalog).join("\n"),
      longListCount,
      hasExistingDefinition: !!existingDefinition,
      existingDefinition: existingDefinition ? existingDefinition.slice(0, 200) : "",
    },
  });

  const llmRes: LlmOrFallback = await completeOrFallback(rendered.messages, () => "", {
    maxTokens: 800,
    agent: rendered.agent,
  });

  appendAudit(db, {
    actor: auth.auth.userId,
    action: "universe_criteria.draft",
    target: oppId,
    now: new Date().toISOString(),
  });

  // provenance는 제안 봉투(비오류 200)에 항상 실린다 — 해석 실패·폴백 봉투에도
  // S1 근원과 단계 재무 유무를 그대로 운반한다 (§4.4).
  const chainFinancials: "present" | "absent" = stageFinancialRows.length > 0 ? "present" : "absent";
  const provenance = buildDraftProvenance(s1, chainFinancials);

  if (llmRes.source !== "llm") {
    // Deterministic fallback (§5.2.8): the support line and evidence only, every direction field empty.
    const draft = deterministicDirection(catalog);
    return ok(
      {
        source: "synthesis",
        provider: llmRes.provider,
        note: stageText(outputLocale, "s6", "universe.note.llm_failed"),
        criteria: null,
        draft,
        counts: directionCounts(draft.checks),
        manifest,
        prompt_version: UNIVERSE_CRITERIA_PROMPT_VERSION,
        provenance,
      },
      200,
      { no_grounding: true },
    );
  }
  const parsed = parseJson(llmRes.text);
  const draft = normalizeDirection(parsed?.direction, catalog);
  if (!draft) {
    return ok(
      {
        source: "llm",
        provider: llmRes.provider,
        note: stageText(outputLocale, "s6", "universe.note.parse_failed"),
        criteria: null,
        draft: null,
        manifest,
        prompt_version: UNIVERSE_CRITERIA_PROMPT_VERSION,
        provenance,
      },
      200,
      { parse_failed: true },
    );
  }
  return ok(
    {
      source: "llm",
      provider: llmRes.provider,
      note: null,
      criteria: criteriaProjection(draft),
      draft,
      counts: directionCounts(draft.checks),
      manifest,
      prompt_version: UNIVERSE_CRITERIA_PROMPT_VERSION,
      provenance,
    },
    200,
    { drafted: true },
  );
}
