// S2 opportunity discovery (opportunity-discovery activity, insight-synthesis
// skill) — derives opportunity candidates from the S1 market analysis of one
// industry: the sizing matrix (anchor, CAGR, segments), the external-forecast
// gap analysis (new/strengthened drivers), qualitative factors, and the chain
// direction. LLM proposes 2–3 opportunities; a deterministic fallback builds
// them from the recorded factors when no LLM is configured. Candidates are
// inserted as `identified` — attractiveness evaluation happens in the funnel.
import { getDb } from "../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, ok } from "../../../../lib/envelope.ts";
import { completeOrFallback, type LlmOrFallback } from "../../../../lib/llm.ts";
import { deriveAndSaveFactors } from "../../../../lib/opportunity-factors.ts";
import { ulid } from "../../../../../../db/lib/ulid.ts";
import { renderPrompt } from "../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { stageText } from "../../../../lib/stage-prose.ts";
import { latestCompletedS1 } from "../../../../lib/s1-reference.ts";

const now = () => new Date().toISOString();

interface DiscoverRow {
  name: string;
  value_chain_node: string | null;
  rationale: string;
  attractiveness_score: number;
  source: string;
}

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "Opportunity discovery requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const body = (await request.json().catch(() => null)) as { industry?: string } | null;
  const industry = body?.industry?.trim();
  if (!industry) return badRequest("invalid_request", "industry (industry name) is required.");
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });

  const ind = db.query("SELECT id FROM md_industry WHERE name_ko = ? LIMIT 1").get(industry) as
    | { id: string }
    | undefined;
  // Discovery happens before any opportunity exists: the industry latest
  // completed S1 is the only legitimate baseline here and is labeled
  // derived_latest (design 2026-12-15 D-1/D-2), recorded in the audit target.
  const version = ind ? latestCompletedS1(db, ind.id) : null;
  if (!version) {
    return badRequest(
      "no_analysis",
      `'${industry}' has no completed market analysis — complete the market analysis (S1) first.`,
    );
  }
  const s1Reference = {
    version_id: version.version_id,
    analysis_id: version.analysis_id,
    version_no: version.version_no,
    resolution: "derived_latest" as const,
    derived: true,
    pin_discarded: false,
    inconsistent: false,
    industry_id: version.industry_id,
    industry_name: version.industry_name,
  };

  const payload = JSON.parse(version.payload) as {
    matrix?: {
      industryLabel?: string;
      anchor?: { total?: number };
      chainDirection?: { position?: string; relatedIndustries?: Array<{ name?: string }> };
      qualitative?: { opportunityFactors?: string[] };
      externalForecast?: { gapAnalysis?: string; newDrivers?: string[] };
      competitive?: { structure?: string };
    };
    stepSummaries?: Array<{ step: number; summary: string }>;
  };
  const m = payload.matrix ?? {};
  const factors = m.qualitative?.opportunityFactors ?? [];
  const newDrivers = m.externalForecast?.newDrivers ?? [];

  const context = [
    `Industry: ${m.industryLabel ?? industry}`,
    `S1 baseline: v${version.version_no} (latest-version reference, unpinned)`,
    m.anchor?.total ? `Reference market size (2026, global): $${m.anchor.total.toFixed(2)}B` : "",
    m.chainDirection?.position ? `Value-chain position: ${m.chainDirection.position}` : "",
    m.chainDirection?.relatedIndustries?.length
      ? `Adjacent industries: ${m.chainDirection.relatedIndustries.map((r) => r.name).join(", ")}`
      : "",
    m.competitive?.structure ? `Competitive structure: ${m.competitive.structure}` : "",
    factors.length ? `Opportunity factors: ${factors.join(" / ")}` : "",
    newDrivers.length ? `New or strengthened drivers (external-forecast gap analysis): ${newDrivers.join(" / ")}` : "",
    m.externalForecast?.gapAnalysis ? `Gap analysis: ${m.externalForecast.gapAnalysis}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  // 중복 방지 — 같은 산업에서 이미 발굴된 기회를 LLM에 제시해 재제출을 차단하고,
  // 응답 후에도 정규화 비교로 1차 필터링한다.
  const existing = db
    .query(
      "SELECT name, rationale FROM opportunity WHERE market_scope = ? AND status != 'dropped' ORDER BY created_at DESC LIMIT 30",
    )
    .all(industry) as Array<{ name: string; rationale: string | null }>;

  const rendered = renderPrompt("s2.discover", {
    outputLocale,
    params: {
      existing: existing.length
        ? existing.map((e) => `- ${e.name}: ${e.rationale ?? ""}`).join("\n")
        : "(none — first discovery)",
      context,
    },
  });

  let proposals: DiscoverRow[];
  const llmRes: LlmOrFallback = await completeOrFallback(rendered.messages, () => "", {
    maxTokens: 1600,
    agent: rendered.agent,
  });
  if (llmRes.source === "llm") {
    const parsed = parseJson(llmRes.text);
    proposals = (Array.isArray(parsed?.opportunities) ? (parsed.opportunities as Array<Record<string, unknown>>) : [])
      .map((o) => ({
        name: typeof o.name === "string" ? o.name.trim().slice(0, 120) : "",
        value_chain_node: typeof o.value_chain_node === "string" ? o.value_chain_node.trim().slice(0, 120) : null,
        rationale: typeof o.rationale === "string" ? o.rationale.trim().slice(0, 600) : "",
        attractiveness_score: clamp(
          typeof o.attractiveness_score === "number" ? Math.round(o.attractiveness_score) : null,
        ),
        source: "llm",
      }))
      .filter((o) => o.name.length > 0)
      .filter(
        (o) =>
          !isSimilar(
            o.name,
            existing.map((e) => e.name),
          ),
      )
      .slice(0, 3);
  } else {
    proposals = [...newDrivers, ...factors].slice(0, 3).map((f, i) => ({
      name: `${industry} — ${f.slice(0, 40)}`,
      value_chain_node:
        m.chainDirection?.position === "upstream"
          ? stageText(outputLocale, "s2", "discover.node.upstream")
          : m.chainDirection?.position === "downstream"
            ? stageText(outputLocale, "s2", "discover.node.downstream")
            : stageText(outputLocale, "s2", "discover.node.midstream"),
      rationale: stageText(outputLocale, "s2", "discover.fallback_rationale", { factor: f }),
      attractiveness_score: 60 - i * 5,
      source: "synthesis",
    }));
  }
  // 배치 내부 중복 제거 + 기존 기회 대조
  const seen: string[] = [...existing.map((e) => e.name)];
  const deduped: typeof proposals = [];
  let duplicatesSkipped = 0;
  for (const o of proposals) {
    if (isSimilar(o.name, seen)) {
      duplicatesSkipped++;
      continue;
    }
    seen.push(o.name);
    deduped.push(o);
  }
  proposals = deduped;
  if (proposals.length === 0) {
    return ok(
      {
        industry,
        inserted: [],
        duplicates_skipped: duplicatesSkipped,
        source: llmRes.source,
        s1_reference: s1Reference,
      },
      200,
      { all_duplicates: true },
    );
  }

  const ts = now();
  const insertedRows = proposals.map((o) => ({ id: ulid(), o }));
  db.transaction(() =>
    insertedRows.forEach(({ id, o }) => {
      db.run(
        `INSERT INTO opportunity (id, name, market_scope, value_chain_node, market_size_krw_m, growth_rate, attractiveness_score, status, rationale, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id,
          o.name,
          industry,
          o.value_chain_node,
          null, // market_size — 단위 환산은 분석가 확정 사항 (앵커 $B는 리포트 참조)
          null, // growth_rate — 산업 CAGR, 분석가 확정 후 입력
          o.attractiveness_score,
          "identified",
          o.rationale,
          "opportunity-discovery",
          ts,
        ],
      );
    }),
  )();
  // 기회/위험 요인 자동 도출 — 사람이 요인을 찾지 않아도 평가 근거가 채워진다.
  for (const { id, o } of insertedRows) {
    try {
      await deriveAndSaveFactors(
        db,
        {
          id,
          name: o.name,
          market_scope: industry,
          value_chain_node: o.value_chain_node,
          rationale: o.rationale,
        },
        { outputLocale, actor: auth.auth.userId },
      );
    } catch (err) {
      console.error("opportunity factor derivation failed:", err);
    }
  }
  const inserted = insertedRows.map(({ id, o }) => ({
    id,
    name: o.name,
    value_chain_node: o.value_chain_node,
    attractiveness_score: o.attractiveness_score,
    source: o.source,
  }));
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "opportunity.discover",
    target: `${industry}:${version.version_id}:${insertedRows.map((r) => r.id).join(",")}`,
    now: ts,
  });

  return ok(
    { industry, inserted, duplicates_skipped: duplicatesSkipped, source: llmRes.source, s1_reference: s1Reference },
    201,
    { count: inserted.length },
  );
}

function clamp(v: number | null): number {
  if (v === null || Number.isNaN(v)) return 50;
  return Math.min(100, Math.max(0, v));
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

/** 이름 정규화 — 공백·구두점 제거, 소문자. */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[" + BS + "s" + BS + "p{P}]/gu, "");
}

/** 기존 기회 중 하나라도 유사하면 true — 완전일치·포함 관계·토큰 Jaccard ≥ 0.6. */
function isSimilar(name: string, existingNames: string[]): boolean {
  const a = normalizeName(name);
  if (!a) return true;
  for (const existing of existingNames) {
    const b = normalizeName(existing);
    if (!b) continue;
    if (a === b || a.includes(b) || b.includes(a)) return true;
    const at = a.split(" ").filter((x) => x);
    const bt = b.split(" ").filter((x) => x);
    if (at.length > 1 && bt.length > 1) {
      const bset = new Set(bt);
      let inter = 0;
      for (const t of new Set(at)) if (bset.has(t)) inter++;
      const union = new Set([...at, ...bt]).size;
      if (union > 0 && inter / union >= 0.6) return true;
    }
  }
  return false;
}
