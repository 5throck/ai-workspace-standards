// S2 business-model-sketch activity (greenfield-agent, scenario-planning
// skill) — generates a one-page business model sketch for an opportunity from
// its linked industry's S1 market analysis. Persisted on the opportunity row
// (sketch_json/sketch_source/sketch_at, migration 0050) so the funnel card can
// show it; regenerating overwrites with a new provenance-stamped version.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { ulid } from "../../../../../../../db/lib/ulid.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { normalizeSketchV2, SKETCH_BLOCKS } from "../../../../../lib/sketch-schema.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageProse, stageText } from "../../../../../lib/stage-prose.ts";
import { insertLocalizedSourceRows } from "../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../lib/localization/enqueue.ts";
import { overlayLocalized } from "../../../../../lib/localization/read.ts";
import { localizeProseDeep } from "../../../../../lib/localization/server-prose.ts";
import { detectLegacyProse } from "../../../../../lib/localization/legacy-prose.ts";
import type { Locale } from "../../../../../i18n/config.ts";
import { resolveS1Reference, s1ReferenceSummary } from "../../../../../lib/s1-reference.ts";

const now = () => new Date().toISOString();

// GET — 현재 비즈니스 모델 검토 + 버전 이력 (ADR-0127). ?version=N으로 과거
// 버전 하나의 전체 내용을 열람할 수 있다. 생성은 POST(사람의 행위)다.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "read");
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const opp = db.query("SELECT id, sketch_json, sketch_source, sketch_at FROM opportunity WHERE id = ?").get(id) as {
    id: string;
    sketch_json: string | null;
    sketch_source: string | null;
    sketch_at: string | null;
  } | null;
  if (!opp) return notFound();

  const url = new URL(request.url);
  const versionParam = url.searchParams.get("version");
  const overlay = (raw: unknown, entityId: string) => {
    if (!raw || typeof raw !== "object") return { sketch: raw, legacyProse: null };
    const legacyProse = detectLegacyProse("opportunity_sketch_version", raw);
    const overlaid = overlayLocalized(raw, "opportunity_sketch_version", entityId, locale as Locale, { db });
    return {
      sketch: localizeProseDeep(overlaid, locale),
      legacyProse,
    };
  };
  if (versionParam) {
    const row = db
      .query(
        "SELECT id, version_no, sketch_json, source, created_at FROM opportunity_sketch_version WHERE opportunity_id = ? AND version_no = ?",
      )
      .get(id, Number(versionParam)) as
      | { id: string; version_no: number; sketch_json: string; source: string | null; created_at: string }
      | undefined;
    if (!row) return notFound();
    let raw: unknown = null;
    try {
      raw = JSON.parse(row.sketch_json) as unknown;
    } catch {
      raw = null;
    }
    const viewed = overlay(raw, row.id);
    return ok({
      id,
      version_no: row.version_no,
      sketch: viewed.sketch,
      source: row.source,
      created_at: row.created_at,
      legacyProse: viewed.legacyProse,
      cached: true,
    });
  }

  const versions = db
    .query(
      "SELECT version_no, source, created_at FROM opportunity_sketch_version WHERE opportunity_id = ? ORDER BY version_no DESC",
    )
    .all(id) as Array<{ version_no: number; source: string | null; created_at: string }>;
  const latestVersion = db
    .query("SELECT id FROM opportunity_sketch_version WHERE opportunity_id = ? ORDER BY version_no DESC LIMIT 1")
    .get(id) as { id: string } | undefined;
  let rawSketch: unknown = null;
  try {
    rawSketch = opp.sketch_json ? (JSON.parse(opp.sketch_json) as unknown) : null;
  } catch {
    rawSketch = null;
  }
  const viewed =
    latestVersion && rawSketch ? overlay(rawSketch, latestVersion.id) : { sketch: rawSketch, legacyProse: null };
  return ok({
    id,
    sketch: viewed.sketch,
    source: opp.sketch_source,
    created_at: opp.sketch_at,
    versions,
    legacyProse: viewed.legacyProse,
    cached: true,
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "Sketch generation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  // regenerateScenarios — 사용자 결정: 시나리오 전제(낙관/기본/비관)는 캔버스
  // 재생성과 성격이 다른 별도 행위다(캔버스는 자유롭게 다시 다듬는 초안,
  // 시나리오는 확정 후 유지되어야 하는 시장 가정). 기본 재생성(force만 true)은
  // 기존 시나리오를 그대로 보존하고 캔버스/시장진입/핵심리스크만 새로 만든다 —
  // 이 플래그가 true일 때만 시나리오도 함께 새로 만든다.
  const body = (await request.json().catch(() => null)) as { force?: boolean; regenerateScenarios?: boolean } | null;

  const opp = db
    .query(
      "SELECT id, name, market_scope, value_chain_node, rationale, sketch_json, sketch_source, sketch_at FROM opportunity WHERE id = ?",
    )
    .get(id) as {
    id: string;
    name: string;
    market_scope: string | null;
    value_chain_node: string | null;
    rationale: string | null;
    sketch_json: string | null;
    sketch_source: string | null;
    sketch_at: string | null;
  } | null;
  if (!opp) return notFound();

  // 이미 스케치가 있으면 재생성(force)이 아닌 한 그대로 돌려준다.
  if (opp.sketch_json && !body?.force) {
    return ok({
      id: opp.id,
      sketch: JSON.parse(opp.sketch_json),
      source: opp.sketch_source,
      created_at: opp.sketch_at,
      cached: true,
    });
  }

  // S1 근거 — 기회 정본 pin(S1 참조 해석기, design 2026-12-15 D-1/D-2).
  // S2 스케치 초안이므로 미고정 기회에 한해 derived_latest 라벨을 허용한다.
  let context = `Opportunity: ${opp.name}\nValue-chain node: ${opp.value_chain_node ?? "unset"}\nRationale: ${opp.rationale ?? "none"}`;
  const s1Ref = resolveS1Reference(db, id, { purpose: "industry_market", allowDerivedLatest: true });
  const version =
    s1Ref.version_id && s1Ref.payload
      ? { payload: s1Ref.payload, version_no: s1Ref.version_no, derived: s1Ref.derived }
      : undefined;
  if (version) {
    context += `\nS1 baseline: v${version.version_no ?? "?"}${version.derived ? " (latest-version reference, unpinned)" : ""}`;
    const m =
      (
        JSON.parse(version.payload) as {
          matrix?: {
            anchor?: { total?: number };
            chainDirection?: { relatedIndustries?: Array<{ name?: string }> };
            competitive?: { structure?: string };
            qualitative?: { opportunityFactors?: string[]; riskFactors?: string[] };
          };
        }
      ).matrix ?? {};
    context += [
      m.anchor?.total ? `\nReference market size (2026 global): $${m.anchor.total.toFixed(2)}B` : "",
      m.chainDirection?.relatedIndustries?.length
        ? `\nAdjacent industries: ${m.chainDirection.relatedIndustries.map((r) => r.name).join(", ")}`
        : "",
      m.competitive?.structure ? `\nCompetitive structure: ${m.competitive.structure}` : "",
      m.qualitative?.opportunityFactors?.length
        ? `\nOpportunity factors: ${m.qualitative.opportunityFactors.join(" / ")}`
        : "",
      m.qualitative?.riskFactors?.length ? `\nRisk factors: ${m.qualitative.riskFactors.join(" / ")}` : "",
    ].join("");
  }

  const rendered = renderPrompt("opportunity.sketch", {
    outputLocale,
    params: { context },
  });
  const res = await completeOrFallback(
    rendered.messages,
    () =>
      JSON.stringify({
        schema: 2,
        canvas: Object.fromEntries(
          SKETCH_BLOCKS.map((k) => [
            k,
            [
              {
                text: stageProse("s2", "sketch.fallback.item"),
                action: "reduce",
                why: stageProse("s2", "sketch.fallback.why"),
              },
            ],
          ]),
        ),
        marketEntry: ["[[needs_verification]]"],
        keyRisks: [stageProse("s2", "sketch.fallback.key_risk")],
        scenarios: [
          { name: stageProse("s2", "sketch.fallback.scenario.optimistic"), assumption: "[[needs_verification]]" },
          { name: stageProse("s2", "sketch.fallback.scenario.base"), assumption: "[[needs_verification]]" },
          { name: stageProse("s2", "sketch.fallback.scenario.pessimistic"), assumption: "[[needs_verification]]" },
        ],
      }),
    { maxTokens: 2400, agent: rendered.agent },
  );

  const text = res.text;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    raw = null;
  }
  // 파싱 실패 시 400 대신 결정론 폴백 스케치로 저장한다 — 스키마 v2 구조는 항상 유지.
  const parseFailed = raw === null;
  const sketch = normalizeSketchV2(raw ?? parseFallback(opp, parseFailed ? "parse_failed" : "not_generated"));
  const storedSketch = { ...sketch, meta: { outputLocale } };

  // 사용자 결정 — 캔버스 재생성과 시나리오 재생성은 서로 다른 행위이므로 한쪽만
  // 명시적으로 요청해도 다른 쪽은 조용히 덮어써지지 않는다:
  //   · 기본 재생성(force만 true) — 캔버스/시장진입/핵심리스크만 새로 만들고
  //     기존 시나리오는 그대로 유지한다.
  //   · 시나리오 재생성(regenerateScenarios=true) — 시나리오만 새로 만들고
  //     캔버스/시장진입/핵심리스크는 기존 값을 그대로 유지한다.
  // 최초 생성(기존 sketch 없음)은 전부 새로 만든다.
  if (opp.sketch_json) {
    try {
      const prev = JSON.parse(opp.sketch_json) as Partial<typeof sketch>;
      if (body?.regenerateScenarios) {
        if (prev.canvas) sketch.canvas = prev.canvas;
        if (prev.errc) sketch.errc = prev.errc;
        if (Array.isArray(prev.marketEntry)) sketch.marketEntry = prev.marketEntry;
        if (Array.isArray(prev.keyRisks)) sketch.keyRisks = prev.keyRisks;
      } else if (Array.isArray(prev.scenarios)) {
        sketch.scenarios = prev.scenarios;
      }
    } catch {
      /* 기존 payload 파싱 실패 — 새로 생성된 내용을 그대로 둔다 */
    }
  }

  const ts = now();
  const source = res.source === "llm" && raw !== null ? "llm" : "synthesis";
  // ADR-0132 — 이미 LLM으로 생성된 스케치가 있는 상태에서 재생성이 LLM 장애로
  // 합성 폴백에 그치면, 기존 버전을 덮어쓰지 않고 실패를 알린다.
  if (opp.sketch_json && opp.sketch_source === "llm" && isLlmConfigured() && source !== "llm") {
    return ok(
      {
        id: opp.id,
        sketch: JSON.parse(opp.sketch_json),
        source: opp.sketch_source,
        created_at: opp.sketch_at,
        cached: true,
        failed: true,
        error: stageText(outputLocale, "s2", "sketch.error.llm_failed"),
      },
      200,
    );
  }
  // ADR-0127 — 버전 이력 append. opportunity.sketch_json은 "현재 버전"이고
  // 과거 검토는 이 테이블에서 열람한다.
  const maxNo = db
    .query("SELECT MAX(version_no) m FROM opportunity_sketch_version WHERE opportunity_id = ?")
    .get(opp.id) as { m: number | null };
  const nextNo = (maxNo.m ?? 0) + 1;
  const versionId = ulid();
  db.transaction(() => {
    db.run(
      `INSERT INTO opportunity_sketch_version (id, opportunity_id, version_no, sketch_json, source, created_by, created_at, s1_sizing_version_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      [versionId, opp.id, nextNo, JSON.stringify(storedSketch), source, auth.auth.userId, ts, s1Ref.version_id ?? null],
    );
    insertLocalizedSourceRows(db, {
      entityType: "opportunity_sketch_version",
      entityId: versionId,
      payload: storedSketch,
      locale: outputLocale,
      createdBy: auth.auth.userId,
      createdAt: ts,
    });
    db.run("UPDATE opportunity SET sketch_json = ?, sketch_source = ?, sketch_at = ? WHERE id = ?", [
      JSON.stringify(storedSketch),
      source,
      ts,
      opp.id,
    ]);
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "opportunity_sketch_version",
      entityId: versionId,
      sourceLocale: outputLocale,
      createdBy: auth.auth.userId,
    });
  } catch (err) {
    console.warn(
      `[sketch] eager localization enqueue failed for ${versionId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  appendAudit(db, { actor: auth.auth.userId, action: "opportunity.sketch", target: `${opp.id}:${source}`, now: ts });
  return ok(
    {
      id: opp.id,
      sketch: storedSketch,
      source,
      created_at: ts,
      version_no: nextNo,
      s1_sizing_version_id: s1Ref.version_id ?? null,
      s1_reference: s1ReferenceSummary(s1Ref),
      cached: false,
    },
    200,
  );
}

/** LLM 응답 파싱 실패 시의 폴백 원문 — normalizeSketchV2가 v2 골격으로 만든다. */
function parseFallback(
  opp: { name: string; rationale: string | null },
  why: "parse_failed" | "not_generated",
): Record<string, unknown> {
  return {
    keyRisks: [stageProse("s2", `sketch.fallback.parse_failed.${why}`, { name: opp.name })],
  };
}
