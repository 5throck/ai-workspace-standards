// S12 사후관리 모니터링 브리프 (ADR-0118) — flow.spec S12 inputs(IC 승인 결정,
// 실행 계획) + 자기 단계 기록(스코어카드·시너지 인증·핵심인재·전환 이력)만
// 컨텍스트로 읽는다. 투자 상태 평가·전환 제안 초안을 제안하며, 전환 결정
// (venture_transition_decision)은 사람이 기록한다. On-demand, 비영속.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { waccStatusView } from "../../../../../lib/wacc-status.ts";
import { effectiveState } from "../../../../../../../db/lib/gate-effective.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../lib/stage-prose.ts";
import type { Locale } from "../../../../../i18n/config.ts";
import { buildRiskHeatmap, heatmapSnapshot } from "../../../../../lib/risk-heatmap.ts";

const TRANSITIONS = [
  "next_tranche_released",
  "held_evidence_incomplete",
  "graduate_to_core",
  "reduce_or_divest",
  "kill_with_learning_captured",
] as const;

interface BriefPayload {
  assessment_draft: string;
  risk_flags: string[];
  transition_suggestion: string | null;
  rationale_draft: string;
  learning_capture_draft: string;
  key_evidence: string[];
  cautions: string[];
}

function normalize(raw: Record<string, unknown>): BriefPayload {
  const suggestion = String(raw.transition_suggestion ?? "").trim();
  const strList = (arr: unknown, max: number) =>
    Array.isArray(arr)
      ? arr
          .map((s) =>
            String(s ?? "")
              .trim()
              .slice(0, 300),
          )
          .filter(Boolean)
          .slice(0, max)
      : [];
  return {
    assessment_draft: String(raw.assessment_draft ?? "")
      .trim()
      .slice(0, 1500),
    risk_flags: strList(raw.risk_flags, 8),
    transition_suggestion: (TRANSITIONS as readonly string[]).includes(suggestion) ? suggestion : null,
    rationale_draft: String(raw.rationale_draft ?? "")
      .trim()
      .slice(0, 1500),
    learning_capture_draft: String(raw.learning_capture_draft ?? "")
      .trim()
      .slice(0, 1000),
    key_evidence: strList(raw.key_evidence, 8),
    cautions: strList(raw.cautions, 8),
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Monitoring-brief generation requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, ctx, { db }));

  // 매니페스트 (flow.spec S12 inputs + 자기 단계 기록)
  const project = db.query("SELECT project_name, track, current_stage_gate FROM md_project WHERE id = ?").get(id) as
    | { project_name: string; track: string | null; current_stage_gate: string | null }
    | undefined;
  const scorecard = db
    .query(
      "SELECT section, measure_key, target_value, actual_value, status FROM venture_scorecard WHERE project_id = ? ORDER BY created_at DESC LIMIT 15",
    )
    .all(id) as Array<{
    section: string;
    measure_key: string;
    target_value: string | null;
    actual_value: string | null;
    status: string | null;
  }>;
  const certs = db
    .query(
      "SELECT run_rate_bp, sustained_quarters, certified_by, signed_at FROM pmi_synergy_certification WHERE project_id = ? ORDER BY created_at DESC LIMIT 5",
    )
    .all(id) as Array<{
    run_rate_bp: number | null;
    sustained_quarters: number | null;
    certified_by: string | null;
    signed_at: string | null;
  }>;
  const talent = db
    .query("SELECT role_ref, status, exit_date FROM pmi_key_talent WHERE project_id = ?")
    .all(id) as Array<{ role_ref: string; status: string; exit_date: string | null }>;
  const transitions = db
    .query(
      "SELECT decision, rationale FROM venture_transition_decision WHERE project_id = ? ORDER BY created_at DESC LIMIT 3",
    )
    .all(id) as Array<{ decision: string; rationale: string }>;
  const icGateRow = db
    .query(
      "SELECT id, gate, decision, decided_by, rationale FROM gate_decision WHERE entity_type = 'project' AND entity_id = ? AND gate IN ('entity_ic','group_ic') ORDER BY decided_at DESC, id DESC LIMIT 1",
    )
    .get(id) as { id: string; gate: string; decision: string; decided_by: string; rationale: string } | undefined;
  // ADR-0186 D6: an IC GO that still awaits its countersign is shown as such, never as an approval in force.
  const icGate = icGateRow
    ? {
        decision: effectiveState(db, id, icGateRow).awaiting
          ? `${icGateRow.decision} (awaiting countersign)`
          : icGateRow.decision,
        rationale: icGateRow.rationale,
      }
    : undefined;

  const manifest = [
    stageText(outputLocale, "s12", "monitoring.manifest.scorecard"),
    stageText(outputLocale, "s12", "monitoring.manifest.synergy_cert"),
    stageText(outputLocale, "s12", "monitoring.manifest.key_talent"),
    stageText(outputLocale, "s12", "monitoring.manifest.transition_history"),
    stageText(outputLocale, "s12", "monitoring.manifest.ic_decision"),
    stageText(outputLocale, "s12", "monitoring.manifest.risk_heatmap"),
  ];
  // ADR-0122 #2 — the heatmap snapshot rides the quarterly briefing too (same server builder as S9/IC).
  const heatmap = heatmapSnapshot(buildRiskHeatmap(db, id, outputLocale), 5);
  const context = [
    `Project: ${project?.project_name ?? id} (track ${project?.track ?? "?"}, stage ${project?.current_stage_gate ?? "?"})`,
    `\n[IC approval decision]\n${icGate ? `${icGate.decision.toUpperCase()} — ${icGate.rationale.slice(0, 200)}` : "Not recorded"}`,
    `\n[Scorecard]\n${scorecard.length > 0 ? scorecard.map((s) => `- ${s.section}/${s.measure_key}: target ${s.target_value ?? "?"} / actual ${s.actual_value ?? "?"} (${s.status ?? "?"})`).join("\n") : "None"}`,
    `\n[Synergy certifications]\n${certs.length > 0 ? certs.map((c) => `- run-rate ${c.run_rate_bp ?? "?"}bp / sustained ${c.sustained_quarters ?? "?"} quarters (${c.signed_at?.slice(0, 10) ?? "?"})`).join("\n") : "None"}`,
    `\n[Key talent]\n${talent.length > 0 ? talent.map((t) => `- ${t.role_ref}: ${t.status}${t.exit_date ? ` (exit ${t.exit_date.slice(0, 10)})` : ""}`).join("\n") : "None"}`,
    `\n[Transition history]\n${transitions.length > 0 ? transitions.map((t) => `- ${t.decision}: ${t.rationale.slice(0, 160)}`).join("\n") : "None"}`,
    `\n[Risk heatmap ${heatmap.snapshot_hash}]\n${heatmap.total > 0 ? `high ${heatmap.counts.high} / mid ${heatmap.counts.mid} / low ${heatmap.counts.low}\n${heatmap.top.map((t) => `- [${t.severity}] ${t.label}${t.mitigation ? ` — mitigation: ${t.mitigation.slice(0, 80)}` : ""}`).join("\n")}` : "No risk plotted"}`,
  ].join("\n");

  let payload: BriefPayload;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("s12.monitoring_brief", {
      outputLocale,
      params: { context, transitionVocabulary: TRANSITIONS.join(" | ") },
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
        payload = normalize(raw as Record<string, unknown>);
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s12", "monitoring.note.llm");
      } else {
        payload = synthesisFallback(scorecard, certs, talent, outputLocale);
        note = stageText(outputLocale, "s12", "monitoring.note.parse_failed");
      }
    } else {
      payload = synthesisFallback(scorecard, certs, talent, outputLocale);
      note = stageText(outputLocale, "s12", "monitoring.note.llm_failed");
    }
  } else {
    payload = synthesisFallback(scorecard, certs, talent, outputLocale);
    note = stageText(outputLocale, "s12", "monitoring.note.unconfigured");
  }

  appendAudit(db, {
    actor: ctx.userId,
    action: "monitoring_brief.generate",
    target: `${id}:${source}`,
    now: new Date().toISOString(),
  });
  return ok(
    { source, provider, note, manifest, brief: payload, risk_heatmap: heatmap, wacc_status: waccStatusView(id) },
    200,
  );
});

function synthesisFallback(
  scorecard: unknown[],
  certs: unknown[],
  talent: unknown[],
  outputLocale: Locale,
): BriefPayload {
  const counts = { scorecard: scorecard.length, certs: certs.length, talent: talent.length };
  return {
    assessment_draft: stageText(outputLocale, "s12", "monitoring.fallback.assessment", counts),
    risk_flags: [],
    transition_suggestion: null,
    rationale_draft: stageText(outputLocale, "s12", "monitoring.fallback.rationale"),
    learning_capture_draft: "",
    key_evidence: [stageText(outputLocale, "s12", "monitoring.fallback.key_evidence", counts)],
    cautions: [stageText(outputLocale, "s12", "monitoring.fallback.caution")],
  };
}
