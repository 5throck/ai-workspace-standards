// Gate decisions for one opportunity — S1~S7 gates (ADR-0094).
// Gates are HUMAN outputs (boundary #2): this route records the decision a
// reviewer made, it does not compute one. HOLD requires an explicit
// missing-artifacts list so a HOLD never reads as a soft pass. The
// MCP get_gate_decisions tool binds to this route — the
// former /api/projects/:id/gate-decisions tree was deleted with the project
// workflow (ADR-0074) and opportunity is the S1~S7 lifecycle carrier.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { gateLocalizationReadiness } from "../../../../../lib/localization/gate-readiness.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { gateGoPrerequisiteGaps, latestGateDecisions, type GateId } from "../../../../../lib/process-flow.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { badRequest, fail, notFound, ok, unprocessable } from "../../../../../lib/envelope.ts";
import { route } from "../../../../../lib/route.ts";
import { humanSessionDenied } from "../../../../../lib/gate-integrity.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";
import { goLadderCheck, goRationaleCheck } from "../../../../../lib/gate-write-checks.ts";
import {
  checkExtrasReferences,
  integrityActive,
  parseDecisionExtras,
  parseS1StaleAckReason,
  recordGateDecisionRow,
} from "../../../../../lib/gate-decision-contract.ts";
import { primeSnapshotCache } from "../../../../../lib/gate-snapshot.ts";
import { captureReviewSnapshot, recordHumanFinalReview } from "../../../../../lib/review/human-final.ts";
import { canonicalRowRef, isSeededRow } from "../../../../../lib/training/row-ref.ts";

// Gate placement (2026-09-12): the opportunity is the S1–S7 carrier, so only
// the S1–S7 gates are recordable here — fs/dd/entity_ic/group_ic belong to the
// project carrier (S8–S12) and are rejected before any write. Existing rows
// are untouched; this validates new recordings only.
const GATES = new Set(["screening", "pre_fs", "target_screening"]);
const DECISIONS = new Set(["go", "hold", "kill"]);

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "read");
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  if (!db.query("SELECT id FROM opportunity WHERE id = ?").get(id)) return notFound();
  const rawHistory = db
    .query(
      `SELECT g.id, g.gate, g.decision, g.rationale, g.missing_artifacts_json, g.judgement_confirmations_json, g.decided_by, g.decided_at,
              g.ai_recommended_decision, g.divergence_reason, n.snapshot_hash, n.acknowledgements_json
       FROM gate_decision g LEFT JOIN gate_decision_snapshot n ON n.decision_id = g.id
       WHERE g.entity_type = 'opportunity' AND g.entity_id = ?
       ORDER BY g.decided_at DESC`,
    )
    .all(id) as Array<{
    id: string;
    gate: string;
    decision: string;
    rationale: string;
    missing_artifacts_json: string | null;
    judgement_confirmations_json: string | null;
    decided_by: string;
    decided_at: string;
    ai_recommended_decision: string | null;
    divergence_reason: string | null;
    snapshot_hash: string | null;
    acknowledgements_json: string | null;
  }>;
  const history = rawHistory.map((v) => {
    let judgement_confirmations: string[] = [];
    try {
      judgement_confirmations = v.judgement_confirmations_json
        ? (JSON.parse(v.judgement_confirmations_json) as string[])
        : [];
    } catch {
      /* corrupt json → none */
    }
    let acknowledgements: Array<{ key: string; kind: string; reason: string }> = [];
    try {
      acknowledgements = v.acknowledgements_json
        ? (JSON.parse(v.acknowledgements_json) as typeof acknowledgements)
        : [];
    } catch {
      /* corrupt json → none */
    }
    return {
      id: v.id,
      gate: v.gate,
      decision: v.decision,
      rationale: v.rationale,
      missing_artifacts: v.missing_artifacts_json ? (JSON.parse(v.missing_artifacts_json) as string[]) : null,
      judgement_confirmations,
      decided_by: v.decided_by,
      decided_at: v.decided_at,
      // ADR-0186: a decision without a snapshot row is "legacy" (recorded before the acknowledged-GO contract; never rewritten).
      legacy: v.snapshot_hash === null,
      snapshot_hash: v.snapshot_hash,
      acknowledgements,
      ai_recommended_decision: v.ai_recommended_decision,
      divergence_reason: v.divergence_reason,
      ...isSeededRow(db, "gate_decision", canonicalRowRef([v.id])),
    };
  });
  // Latest decision per gate — same helper as the process engine (ADR-0094),
  // so the tie-breaking rule cannot drift between surfaces.
  const latestMap = latestGateDecisions("opportunity", id);
  const latest = [...latestMap.entries()].map(([gate, v]) => ({
    gate,
    decision: v.decision,
    rationale: v.rationale,
    missing_artifacts: v.missing,
    // ADR-0182 §5 — the 판단 필요 claims the human confirmed with this decision,
    // so the buckets can render the saved state instead of pending checkboxes.
    judgement_confirmations: v.judgementConfirmations,
    ...isSeededRow(db, "gate_decision", canonicalRowRef([v.id])),
  }));
  return ok({ latest, history }, 200, { count: history.length });
});

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  // A gate verdict is a human act: web session only (no bearer token, agent identity or delegated MCP principal).
  const early = humanSessionDenied(request, null);
  if (early) return early;
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const human = humanSessionDenied(request, ctx);
  if (human) return human;
  {
    const denied = requireBusinessActor(ctx, "write", {
      viewerMessage: "Recording gate decisions requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    gate?: string;
    decision?: string;
    rationale?: string;
    missing_artifacts?: string[];
    // ADR-0097 back-compat: optional provenance link to the committee
    // deliberation that proposed this decision (0066 nullable column).
    gate_evaluation_id?: string;
    learning_capture?: string;
    // ADR-0182 §5 — needs_judgement claims the human marks as reviewed.
    // Optional, never validated against the review records, never blocks.
    judgement_confirmations?: string[];
    // ADR-0186 D1/D9 - the human acts of the decision contract (see lib/gate-decision-contract.ts).
    snapshot_hash?: string;
    acknowledgements?: unknown;
    brief_id?: string;
    divergence_reason?: string;
    kill_override_id?: string;
    // Design 2026-12-15 D-7 — optional stale acknowledgement (Phase 2 guard).
    s1_stale_acknowledgement?: { reason?: string };
  } | null;
  if (!body?.gate || !GATES.has(body.gate)) {
    return badRequest(
      "invalid_request",
      `gate must be one of ${[...GATES].join("|")} — fs/dd/entity_ic/group_ic are project-carrier (S8–S12) gates and belong on /api/projects/[id]/gate-decisions.`,
    );
  }
  if (!body.decision || !DECISIONS.has(body.decision)) {
    return badRequest("invalid_request", `decision must be one of ${[...DECISIONS].join("|")}.`);
  }
  const rationale = body.rationale?.trim();
  if (!rationale)
    return badRequest(
      "invalid_request",
      "rationale is required — a gate decision without its reasoning is not recordable.",
    );
  // HOLD must carry the list of what is missing; otherwise it reads as a soft pass.
  const missing = (body.missing_artifacts ?? []).map((m) => m.trim()).filter(Boolean);
  if (body.decision === "hold" && missing.length === 0) {
    return badRequest(
      "hold_requires_artifacts",
      "A HOLD decision requires missing_artifacts (the list of incomplete deliverables).",
    );
  }
  // ADR-0152 — every KILL carries learning capture (422 when absent).
  const learningCapture = body.learning_capture?.trim() || null;
  if (body.decision === "kill" && !learningCapture) {
    return unprocessable(
      "learning_capture_required",
      "A KILL decision requires learning_capture — lessons from the kill reason must be captured (ADR-0152).",
    );
  }
  const db = getDb();
  const opp = db.query("SELECT id, name FROM opportunity WHERE id = ?").get(id) as { id: string; name: string } | null;
  if (!opp) return notFound();
  // ADR-0186: shape of the contract fields is validated whatever the flag mode; they are consumed only when a family is on.
  const parsedExtras = parseDecisionExtras(body as Record<string, unknown>);
  if (!parsedExtras.ok) return parsedExtras.response;
  const extras = integrityActive() ? parsedExtras.extras : null;
  if (extras) {
    const refDenied = checkExtrasReferences(db, "opportunity", id, body.gate, extras);
    if (refDenied) return refDenied;
  }
  // Wave C-3 (pilot-009 D-4): GO needs the gate's stage prerequisites complete.
  // HOLD/KILL stay allowed anytime. New writes only — existing rows are untouched.
  if (body.decision === "go") {
    // ADR-0186 D7 (family `ladder`): screening -> pre_fs -> (target_screening) on the track ladder.
    const ladderDenied = goLadderCheck({ entityType: "opportunity", entityId: id, gate: body.gate, actor: ctx.userId });
    if (ladderDenied) return ladderDenied;
    const gaps = gateGoPrerequisiteGaps(
      { type: "opportunity", id },
      body.gate as GateId,
      await resolveRequestLocale(request, ctx, { db }),
    );
    if (gaps.length > 0) {
      return fail(
        409,
        "gate_prerequisites_incomplete",
        `GO is not allowed — prerequisite steps of the ${body.gate} stage are incomplete: ${gaps.join("; ")}. HOLD or KILL can be recorded at any time.`,
        { gaps },
      );
    }
    // ADR-0186 D2 (family `rationale`): GO only - HOLD and KILL are never blocked by the integrity families.
    const rationaleDenied = goRationaleCheck(
      { entityType: "opportunity", entityId: id, gate: body.gate, actor: ctx.userId },
      rationale,
    );
    if (rationaleDenied) return rationaleDenied;
  }

  const nowTs = new Date().toISOString();
  // ADR-0097 back-compat: gate_evaluation_id is optional provenance — when
  // present it must reference an existing gate_evaluation. The confirming
  // record itself is still written by THIS human action, never by the
  // committee session.
  const gateEvaluationId = body.gate_evaluation_id?.trim() || null;
  if (gateEvaluationId && !db.query("SELECT id FROM gate_evaluation WHERE id = ?").get(gateEvaluationId)) {
    return badRequest(
      "invalid_request",
      "gate_evaluation_id does not exist — check the gate_evaluation of the committee session.",
    );
  }
  // Provenance binding: the cited evaluation's process_run must address THIS
  // opportunity — another entity's proposal cannot be recorded as this gate's
  // provenance.
  if (gateEvaluationId) {
    const bound = db
      .query(
        `SELECT e.id FROM gate_evaluation e JOIN process_run r ON r.id = e.process_run_id
         WHERE e.id = ? AND r.entity_type = 'opportunity' AND r.entity_id = ?`,
      )
      .get(gateEvaluationId, id);
    if (!bound) {
      return badRequest(
        "provenance_mismatch",
        "gate_evaluation_id is not an output of this opportunity's committee session.",
      );
    }
  }
  // ADR-0153 — snapshot the artifact as the human saw it, BEFORE the decision lands.
  const reviewSnapshot = captureReviewSnapshot(body.gate, id);
  // ADR-0182 §5 — the checked "판단 필요" claims ride with the decision as a
  // sidecar snapshot (no new table). Optional and never blocking.
  const judgementConfirmations = Array.isArray(body.judgement_confirmations)
    ? [...new Set(body.judgement_confirmations.map((c) => String(c).trim().slice(0, 300)).filter(Boolean))].slice(0, 30)
    : [];
  // ADR-0186: legacy single INSERT when no snapshot family is on; otherwise ONE BEGIN IMMEDIATE transaction holds the
  // recomputed snapshot (opportunity gates keep outcomes in the snapshot only), the contract checks, the decision row and its snapshot.
  const recorded = recordGateDecisionRow(db, {
    entityType: "opportunity",
    entityId: id,
    gate: body.gate,
    decision: body.decision as "go" | "hold" | "kill",
    storedRationale: rationale,
    missingArtifactsJson: body.decision === "hold" ? JSON.stringify(missing) : null,
    actor: ctx.userId,
    gateEvaluationId,
    learningCapture: body.decision === "kill" ? learningCapture : null,
    judgementConfirmationsJson: judgementConfirmations.length > 0 ? JSON.stringify(judgementConfirmations) : null,
    extras,
    s1StaleAckReason: parseS1StaleAckReason(body as unknown as Record<string, unknown>),
    now: nowTs,
    ip: resolveClientIdentity(request).ip,
  });
  if (!recorded.ok) {
    if (recorded.built)
      primeSnapshotCache(
        {
          entityType: "opportunity",
          entityId: id,
          gate: body.gate,
          actor: ctx.userId,
          briefId: extras?.briefId ?? null,
        },
        recorded.built,
      );
    return fail(recorded.failure.status, recorded.failure.code, recorded.failure.message, recorded.failure.details);
  }
  const gid = recorded.id;
  // ADR-0153 — human_final review row: a side effect of THIS human POST only.
  recordHumanFinalReview(reviewSnapshot, ctx.userId, body.decision);
  // Advisory pre-gate localization acknowledgement (design
  // 2026-12-21-localization-request-workflow §6): never blocks the decision,
  // records counts/locales only when gate artifacts still lack translations.
  try {
    const readiness = gateLocalizationReadiness(db, "opportunity", id, body.gate);
    if (readiness.totals.missing_fields > 0 || readiness.totals.source_missing > 0) {
      appendAudit(db, {
        actor: ctx.userId,
        action: "gate_decision.localization_ack",
        target: `opportunity:${id}#gate:${body.gate}#decision:${body.decision}#locales:${readiness.locales.map((l) => l.locale).join(",")}#missing_fields:${readiness.totals.missing_fields}#source_missing:${readiness.totals.source_missing}`,
        now: new Date().toISOString(),
      });
    }
  } catch (err) {
    // Advisory audit must never turn a recorded decision into a 500.
    console.error(
      `[gate-decision] localization acknowledgement audit failed for opportunity:${id}:`,
      err instanceof Error ? err.message : err,
    );
  }
  return ok(
    {
      id: gid,
      gate: body.gate,
      decision: body.decision,
      snapshot_hash: recorded.snapshotHash,
      acknowledgements: recorded.acknowledgements.length,
    },
    201,
  );
});
