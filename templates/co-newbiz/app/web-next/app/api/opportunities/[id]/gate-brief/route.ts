// Gate brief (opportunity gates: screening / pre_fs / target_screening) —
// ADR-0118. The LLM proposes go/hold/kill + a rationale draft from the gate's
// manifest artifacts (flow.spec stage inputs + own stage state); the human
// records the gate in POST /gate-decisions. On-demand, nothing persisted.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import {
  buildGateContext,
  gateManifest,
  normalizeGateBrief,
  synthesisGateBrief,
  OPPORTUNITY_GATE_BRIEFS,
} from "../../../../../lib/gate-brief.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../lib/stage-prose.ts";
import {
  KILL_MANIFEST_ENTRY,
  briefKillEvaluation,
  killContextBlock,
  persistBriefRecord,
} from "../../../../../lib/gate-brief-integrity.ts";
import { resolveS1Reference, s1ReferenceSummary } from "../../../../../lib/s1-reference.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  {
    const denied = requireBusinessActor(ctx, "write", {
      viewerMessage: "Gate-brief generation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const outputLocale = await resolveRequestLocale(request, ctx, { db: getDb() });
  const body = (await request.json().catch(() => null)) as { gate?: string } | null;
  const gate = body?.gate?.trim() ?? "";
  if (!(OPPORTUNITY_GATE_BRIEFS as readonly string[]).includes(gate)) {
    return badRequest("invalid_request", `gate must be one of: ${OPPORTUNITY_GATE_BRIEFS.join(" | ")}.`);
  }
  const db = getDb();
  if (!db.query("SELECT id FROM opportunity WHERE id = ?").get(id)) return notFound();

  // ADR-0186 D3: kill-criteria outcomes are evaluated (and, for a project gate, persisted) before the brief is composed.
  const killEval = briefKillEvaluation(db, {
    entityType: "opportunity",
    entityId: id,
    gate,
    actor: ctx.userId,
    ip: resolveClientIdentity(request).ip,
  });
  const baseManifest = gateManifest("opportunity", gate, outputLocale);
  if (!baseManifest) return badRequest("invalid_request", `unknown opportunity gate: ${gate}.`);
  const manifest = killEval ? [...baseManifest, KILL_MANIFEST_ENTRY] : baseManifest;
  const context =
    buildGateContext(db, "opportunity", id, gate, outputLocale) + (killEval ? killContextBlock(killEval.kill) : "");
  // Design 2026-12-15 D-4: record the S1 reference the brief actually read.
  const s1Reference = s1ReferenceSummary(resolveS1Reference(db, id, { purpose: "industry_market" }));

  let brief: ReturnType<typeof normalizeGateBrief>;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("opportunity.gate_brief", {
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
        note = stageText(outputLocale, "s4", "gate_brief.note.llm");
      } else {
        brief = synthesisGateBrief(db, "opportunity", id, gate, manifest, outputLocale);
        note = stageText(outputLocale, "s4", "gate_brief.note.parse_failed");
      }
    } else {
      brief = synthesisGateBrief(db, "opportunity", id, gate, manifest, outputLocale);
      note = stageText(outputLocale, "s4", "gate_brief.note.llm_failed");
    }
  } else {
    brief = synthesisGateBrief(db, "opportunity", id, gate, manifest, outputLocale);
    note = stageText(outputLocale, "s4", "gate_brief.note.unconfigured");
  }

  // ADR-0186 D9: the recommendation is stored beside the later human decision (brief_id travels with the decision).
  const briefId = persistBriefRecord(db, {
    entityType: "opportunity",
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
    },
    200,
  );
});
