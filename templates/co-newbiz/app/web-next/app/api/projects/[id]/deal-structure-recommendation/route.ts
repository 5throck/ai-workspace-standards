// S10 투자구조 설계 LLM 추천 (ADR-0118) — flow.spec S10 inputs(S8 채택 BC,
// S9 DD 발견사항, WACC·hurdle) + 자기 단계 현재 가설/재원 상태만 컨텍스트로
// 읽는다. 차량·지분·수단·4축 노트 초안을 제안하며 저장은 사람의 행위다.
// On-demand, 비영속, 폴백은 vehicle을 위조하지 않는다.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { listBusinessCases, latestAdoption } from "../../../../../lib/business-case.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../lib/stage-prose.ts";
import { staleTargetDenied } from "../../../../../lib/s8-stale-target.ts";
import type { Locale } from "../../../../../i18n/config.ts";

const VEHICLES = ["direct", "spc", "holdco", "spinoff", "jv"] as const;

function fallbackFourAxisNote(outputLocale: Locale): string {
  return stageText(outputLocale, "s10", "deal_structure.fallback.four_axis_unavailable");
}

interface RecoPayload {
  vehicle: string | null;
  stake_type: string | null;
  instrument_mix: string | null;
  four_axis: {
    tax_structure_note: string;
    liability_isolation_note: string;
    financing_leverage_note: string;
    exit_structure_note: string;
  };
  rationale_draft: string;
  key_evidence: string[];
  cautions: string[];
}

function normalize(raw: Record<string, unknown>, outputLocale: Locale): RecoPayload {
  const vehicle = String(raw.vehicle ?? "")
    .trim()
    .toLowerCase();
  const axis = (raw.four_axis ?? {}) as Record<string, unknown>;
  const note = (k: string) =>
    String(axis[k] ?? "")
      .trim()
      .slice(0, 400);
  const fallback = fallbackFourAxisNote(outputLocale);
  return {
    vehicle: (VEHICLES as readonly string[]).includes(vehicle) ? vehicle : null,
    stake_type:
      String(raw.stake_type ?? "")
        .trim()
        .slice(0, 120) || null,
    instrument_mix:
      String(raw.instrument_mix ?? "")
        .trim()
        .slice(0, 200) || null,
    four_axis: {
      tax_structure_note: note("tax_structure_note") || fallback,
      liability_isolation_note: note("liability_isolation_note") || fallback,
      financing_leverage_note: note("financing_leverage_note") || fallback,
      exit_structure_note: note("exit_structure_note") || fallback,
    },
    rationale_draft: String(raw.rationale_draft ?? "")
      .trim()
      .slice(0, 1500),
    key_evidence: Array.isArray(raw.key_evidence)
      ? raw.key_evidence
          .map((s) =>
            String(s ?? "")
              .trim()
              .slice(0, 300),
          )
          .filter(Boolean)
          .slice(0, 8)
      : [],
    cautions: Array.isArray(raw.cautions)
      ? raw.cautions
          .map((s) =>
            String(s ?? "")
              .trim()
              .slice(0, 300),
          )
          .filter(Boolean)
          .slice(0, 8)
      : [],
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Deal-structure recommendation generation requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, ctx, { db }));
  // ADR-0206: no LLM recommendation is generated on a stale basis (excluded target / adoption differs from the selection).
  const staleDenied = staleTargetDenied(id);
  if (staleDenied) return staleDenied;

  // 매니페스트 (flow.spec S10 inputs + 자기 단계 상태)
  const adoption = latestAdoption(id);
  const { cases, archived } = listBusinessCases(id);
  const adoptedCase = adoption ? [...cases, ...archived].find((c) => c.id === adoption.modelId) : undefined;
  const findings = db
    .query(
      "SELECT category, description, value_impact FROM dd_finding WHERE project_id = ? AND target_id IS NULL ORDER BY created_at DESC LIMIT 6",
    )
    .all(id) as Array<{ category: string; description: string; value_impact: string | null }>;
  const waccRows = db
    .query(
      `SELECT assumption_key, value FROM (
         SELECT assumption_key, value, ROW_NUMBER() OVER (PARTITION BY assumption_key ORDER BY as_of DESC, id DESC) AS rn
         FROM assumption WHERE assumption_key IN ('wacc','hurdle_irr')
       ) WHERE rn = 1`,
    )
    .all() as Array<{ assumption_key: string; value: string }>;
  const hypothesis = db
    .query(
      "SELECT vehicle, stake_type, instrument_mix, four_axis_review_completed FROM deal_structure_hypothesis WHERE project_id = ? ORDER BY hypothesized_at DESC, id DESC LIMIT 1",
    )
    .get(id) as
    | {
        vehicle: string | null;
        stake_type: string | null;
        instrument_mix: string | null;
        four_axis_review_completed: number;
      }
    | undefined;
  const financing = db
    .query(
      "SELECT kind, COUNT(*) n, SUM(amount_krw_m) total FROM financing_sources_uses WHERE project_id = ? GROUP BY kind",
    )
    .all(id) as Array<{ kind: string; n: number; total: number | null }>;

  const manifest = [
    stageText(outputLocale, "s10", "deal_structure.manifest.s8_adopted"),
    stageText(outputLocale, "s10", "deal_structure.manifest.s9_dd_findings"),
    stageText(outputLocale, "s10", "deal_structure.manifest.wacc_hurdle"),
    stageText(outputLocale, "s10", "deal_structure.manifest.stage_state"),
  ];
  const context = [
    `Project: ${id}`,
    `\n[S8 adopted BC]\n${adoptedCase ? `${adoptedCase.name} (${adoptedCase.kind}${adoptedCase.scenario ? `, ${adoptedCase.scenario}` : ""})` : "None adopted — generate and adopt a case first"}`,
    `\n[S9 DD findings]\n${findings.length > 0 ? findings.map((f) => `- [${f.category}] ${f.description.slice(0, 160)}${f.value_impact ? ` (value impact: ${f.value_impact})` : ""}`).join("\n") : "None"}`,
    `\n[WACC and hurdle]\n${waccRows.length > 0 ? waccRows.map((w) => `${w.assumption_key}: ${w.value}`).join("\n") : "None"}`,
    `\n[Current stage]\nExisting hypothesis: ${hypothesis ? `${hypothesis.vehicle ?? "?"} (four-axis ${hypothesis.four_axis_review_completed ? "complete" : "incomplete"})` : "None"}\nFinancing: ${financing.length > 0 ? financing.map((f) => `${f.kind} ${f.total ?? 0}M (${f.n} entries)`).join(", ") : "None"}`,
  ].join("\n");

  let payload: RecoPayload;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("s10.deal_structure_recommendation", {
      outputLocale,
      params: { context },
    });
    const res = await completeOrFallback(rendered.messages, () => "", {
      maxTokens: 2000,
      agent: rendered.agent,
    });
    if (res.source === "llm") {
      const start = res.text.indexOf("{");
      const end = res.text.lastIndexOf("}");
      let raw: unknown = null;
      if (start !== -1 && end > start) {
        try {
          raw = JSON.parse(res.text.slice(start, end + 1)) as unknown;
        } catch {
          raw = null;
        }
      }
      if (raw) {
        payload = normalize(raw as Record<string, unknown>, outputLocale);
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s10", "deal_structure.note.llm");
      } else {
        payload = synthesisFallback(adoption != null, outputLocale);
        note = stageText(outputLocale, "s10", "deal_structure.note.parse_failed");
      }
    } else {
      payload = synthesisFallback(adoption != null, outputLocale);
      note = stageText(outputLocale, "s10", "deal_structure.note.llm_failed");
    }
  } else {
    payload = synthesisFallback(adoption != null, outputLocale);
    note = stageText(outputLocale, "s10", "deal_structure.note.unconfigured");
  }

  appendAudit(db, {
    actor: ctx.userId,
    action: "deal_structure_recommendation.generate",
    target: `${id}:${source}`,
    now: new Date().toISOString(),
  });
  return ok({ source, provider, note, manifest, recommendation: payload }, 200);
});

function synthesisFallback(hasAdoption: boolean, outputLocale: Locale): RecoPayload {
  const fallback = fallbackFourAxisNote(outputLocale);
  return {
    vehicle: null,
    stake_type: null,
    instrument_mix: null,
    four_axis: {
      tax_structure_note: fallback,
      liability_isolation_note: fallback,
      financing_leverage_note: fallback,
      exit_structure_note: fallback,
    },
    rationale_draft: hasAdoption
      ? stageText(outputLocale, "s10", "deal_structure.fallback.rationale_with_adoption")
      : stageText(outputLocale, "s10", "deal_structure.fallback.rationale_no_adoption"),
    key_evidence: [],
    cautions: [stageText(outputLocale, "s10", "deal_structure.fallback.caution")],
  };
}
