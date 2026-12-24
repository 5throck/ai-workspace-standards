// Gate brief (project gates: fs / dd / entity_ic / group_ic) — ADR-0118.
// Opportunity gate-brief's project-side twin: the manifest artifacts come from
// the IC package inputs (adopted BC, DD state, RAG proposal, deal-structure
// hypothesis, prior gate decisions); the human records the gate. On-demand,
// nothing persisted.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { reconfirmNotice } from "../../../../../lib/reconfirm.ts";
import { waccStatusView } from "../../../../../lib/wacc-status.ts";
import { resolveS8Staleness } from "../../../../../lib/business-case.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { recomputeRag } from "../../../../../../../db/lib/rag-service.ts";
import {
  buildGateContext,
  projectGateManifest,
  normalizeGateBrief,
  synthesisGateBrief,
  PROJECT_GATE_BRIEFS,
} from "../../../../../lib/gate-brief.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../lib/stage-prose.ts";
import {
  KILL_MANIFEST_ENTRY,
  briefKillEvaluation,
  killContextBlock,
  persistBriefRecord,
} from "../../../../../lib/gate-brief-integrity.ts";
import { resolveProjectS1Reference, s1ReferenceSummary } from "../../../../../lib/s1-reference.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Gate-brief generation requires the analyst role or higher."),
    );
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { gate?: string; locale?: unknown } | null;
  const gate = body?.gate?.trim() ?? "";
  if (!(PROJECT_GATE_BRIEFS as readonly string[]).includes(gate)) {
    return badRequest("invalid_request", `gate must be one of: ${PROJECT_GATE_BRIEFS.join(" | ")}.`);
  }
  if (!visibleProject(ctx, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const outputLocale = resolveOutputLocale(
    await resolveRequestLocale(request, ctx, { db, explicit: body?.locale ?? null }),
  );

  // ADR-0186 D3: kill-criteria outcomes are evaluated (and, for a project gate, persisted) before the brief is composed.
  const killEval = briefKillEvaluation(db, {
    entityType: "project",
    entityId: id,
    gate,
    actor: ctx.userId,
    ip: resolveClientIdentity(request).ip,
  });
  const baseManifest = projectGateManifest(db, id, gate, outputLocale);
  if (!baseManifest) return badRequest("invalid_request", `unknown project gate: ${gate}.`);
  const manifest = killEval ? [...baseManifest, KILL_MANIFEST_ENTRY] : baseManifest;
  // Gate-package assembly refreshes the RAG proposal first (Wave F-5) so the
  // brief reads the current assessment, not a stale or empty table. Only the
  // IC gates carry a RAG artifact in their manifest.
  if (gate === "entity_ic" || gate === "group_ic") {
    try {
      recomputeRag(db, id, "gate_brief", { actor: ctx.userId });
    } catch (err) {
      console.error(`gate-brief: rag recompute failed for ${id}: ${(err as Error).message}`);
    }
  }
  const context =
    buildGateContext(db, "project", id, gate, outputLocale) + (killEval ? killContextBlock(killEval.kill) : "");
  // Design 2026-12-15 D-2/D-4: project gate brief reads the source opportunity
  // pin (plus the adopted BC snapshot as artifact context) and records it.
  const projectRef = resolveProjectS1Reference(db, id, { purpose: "industry_market" });
  const s1Reference = {
    ...s1ReferenceSummary(projectRef.reference),
    source_opportunity_id: projectRef.source_opportunity_id,
    adopted_business_case: projectRef.adopted_business_case
      ? {
          model_id: projectRef.adopted_business_case.model_id,
          s1_sizing_version_id: projectRef.adopted_business_case.s1_sizing_version_id,
          entry_market_derivation_hash: projectRef.adopted_business_case.entry_market_derivation_hash,
        }
      : null,
  };

  let brief: ReturnType<typeof normalizeGateBrief>;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("project.gate_brief", {
      outputLocale,
      params: { gate, context },
    });
    const res = await completeOrFallback(rendered.messages, () => "", {
      maxTokens: 1600,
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
        brief = normalizeGateBrief(raw);
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s11", "gate_brief.note.llm");
      } else {
        brief = synthesisGateBrief(db, "project", id, gate, manifest, outputLocale);
        note = stageText(outputLocale, "s11", "gate_brief.note.parse_failed");
      }
    } else {
      brief = synthesisGateBrief(db, "project", id, gate, manifest, outputLocale);
      note = stageText(outputLocale, "s11", "gate_brief.note.llm_failed");
    }
  } else {
    brief = synthesisGateBrief(db, "project", id, gate, manifest, outputLocale);
    note = stageText(outputLocale, "s11", "gate_brief.note.unconfigured");
  }

  // ADR-0186 D9: the recommendation is stored beside the later human decision (brief_id travels with the decision).
  const briefId = persistBriefRecord(db, {
    entityType: "project",
    entityId: id,
    gate,
    actor: ctx.userId,
    brief,
    source,
    provider,
    evalRunId: killEval?.evalRunId ?? null,
    s1Reference,
  });
  appendAudit(db, {
    actor: ctx.userId,
    action: "gate_brief.generate",
    target: `${id}:${gate}:${source}`,
    now: new Date().toISOString(),
  });
  return ok(
    {
      source,
      provider,
      note,
      manifest,
      gate,
      brief,
      brief_id: briefId,
      kill: killEval?.kill ?? null,
      s1_reference: s1Reference,
      wacc_status: waccStatusView(id, db),
      staleness: resolveS8Staleness(id),
      reconfirmation: reconfirmNotice(db, id),
    },
    200,
  );
});
