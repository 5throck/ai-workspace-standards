// POST /api/projects/[id]/transition-decision — the S12 human-only recorder
// surface (ADR-0101 §2, ADR-0053 recorder pattern). The venture-portfolio-IC
// makes the transition decision in the IC sitting; the session user (the
// procedure's recorder, operated per the ADR-0100 pattern) RECORDS it here —
// the route records, it never decides. That is why decided_by is pinned to
// the fixed human-role string 'venture-portfolio-ic' by the 0071 CHECK, while
// the recorder's identity travels the run/actor lineage (ADR-0005): the row's
// run_id (created here as a recorder run when the caller supplies none, or
// reused when the caller passes one belonging to this project) carries
// created_by = session user, echoed back as recorded_by. No separate
// recorded_by column exists — the ADR-0101 §1 schema is followed verbatim.
//
// Route-level rules: the 5-vocabulary is validated server-side (mirroring the
// 0071 CHECK and PORTFOLIO_TRANSITIONS), rationale is mandatory non-empty,
// and each transition requires its dedicated record column (ADR-0151, from
// the 2026-10-02 migration: tranche_condition for next_tranche_released /
// held_evidence_incomplete, core_handoff for graduate_to_core, divest_plan
// for reduce_or_divest, learning_capture for kill_with_learning_captured —
// ADR-0101 §2 + ADR-0150 criteria 3-6). The table is
// append-only — repeated POSTs for the same review_cycle are NEW ledger rows,
// never updates; readers surface the latest by (decided_at, id).
// Deny-by-default: non-members 404 (FR-SEC-01); viewer 403; admins excluded
// by role separation.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit, logDataAccess } from "../../../../../../../db/lib/access-control.ts";
import { ulid } from "../../../../../../../db/lib/ulid.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";
import { PORTFOLIO_TRANSITIONS } from "../../../../../lib/process-flow.ts";
import { currentReviewCycle, isValidReviewCycle } from "../../../../../lib/portfolio.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../lib/stage-prose.ts";
import { storedTextLocalization } from "../../../../../lib/localization/stored-text.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import {
  captureReviewSnapshot,
  recordHumanFinalForStageArtifacts,
  recordHumanFinalReview,
} from "../../../../../lib/review/human-final.ts";

/** The decider of record is ALWAYS the human role (design boundary #2). */
const DECIDED_BY = "venture-portfolio-ic";
const KILL_DECISION = "kill_with_learning_captured";
// ADR-0151 migration date — the route writes only NEW rows, so the
// per-decision record requirement is enforced unconditionally here; the
// grandfathering predicate (decided_at < 2026-10-02 keeps the old
// rationale-only contract) lives in the S12 completion predicate
// (PROJECT_STAGE_COMPLETION.S12) for pre-migration ledger rows.
// ADR-0150 criteria 3-5 — each transition's dedicated record column. The
// route requires it non-empty at write time (per-decision CHECK-style
// enforcement; migration-level CHECKs are not expressible in SQLite),
// mirroring the learning_capture requirement for kills (criterion 6).
const TRANSITION_RECORD_COLUMNS: Record<string, "tranche_condition" | "core_handoff" | "divest_plan"> = {
  next_tranche_released: "tranche_condition",
  held_evidence_incomplete: "tranche_condition",
  graduate_to_core: "core_handoff",
  reduce_or_divest: "divest_plan",
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Recording portfolio transition decisions requires the analyst role or higher."),
    );
  const { id } = await params;
  const project = visibleProject(ctx, id);
  if (!project) return notFound();

  const body = (await request.json().catch(() => null)) as {
    decision?: string;
    rationale?: string;
    learning_capture?: string;
    review_cycle?: string;
    run_id?: string;
    locale?: unknown;
  } | null;

  // 5-vocabulary — the TypeScript mirror of the 0071 CHECK.
  const decision = body?.decision;
  if (!decision || !PORTFOLIO_TRANSITIONS.includes(decision as (typeof PORTFOLIO_TRANSITIONS)[number])) {
    return badRequest(
      "invalid_request",
      `decision must be one of: ${PORTFOLIO_TRANSITIONS.join(" | ")} (the S12 five-term vocabulary, flow.spec v2.0.0).`,
    );
  }
  // A kill is a governed decision, not a silent starve — rationale AND, for
  // kills, the learning capture are both mandatory.
  const rationale = (body?.rationale ?? "").trim();
  if (!rationale)
    return badRequest(
      "invalid_request",
      "rationale is required — a transition decision cannot be recorded without a basis.",
    );
  const learningCapture = (body?.learning_capture ?? "").trim();
  if (decision === KILL_DECISION && !learningCapture) {
    return badRequest(
      "invalid_request",
      "A kill_with_learning_captured decision requires learning_capture — lessons must be recovered into the playbook (ADR-0101 §2).",
    );
  }
  // ADR-0151 — criteria 3-5 decisions require their dedicated record column
  // (applies from the 2026-10-02 migration date; pre-migration ledger rows
  // are grandfathered at the predicate, not here — new rows always comply).
  const recordColumn = TRANSITION_RECORD_COLUMNS[decision];
  const recordValue = recordColumn
    ? (((body as Record<string, unknown> | null)?.[recordColumn] as string | undefined) ?? "").trim()
    : "";
  if (recordColumn && !recordValue) {
    return badRequest(
      "invalid_request",
      `A ${decision} decision requires ${recordColumn} — per-transition decision attachments must be recorded as ledger columns (ADR-0151, migration 2026-10-02 applied).`,
    );
  }

  const now = new Date().toISOString();
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, ctx, { db, explicit: body?.locale ?? null });

  // Review cycle: explicit, else the quarter containing now. Shape-checked
  // server-side (the 0024/0071 GLOB CHECK backs this up at the table).
  const cycle = body?.review_cycle ?? currentReviewCycle(new Date(now));
  if (!isValidReviewCycle(cycle)) {
    return badRequest("invalid_request", "review_cycle must match YYYY-Q[1-4] (e.g. 2026-Q3).");
  }

  // Recorder lineage (ADR-0005): reuse the caller's run when it belongs to
  // this project, else open a recorder run owned by the session user. The
  // run — not a second column — is how the recorder's identity is tracked
  // alongside the pinned decided_by human role (ADR-0101 §1).
  let runId = (body?.run_id ?? "").trim();
  if (runId) {
    const run = db.query("SELECT id, project_id FROM run WHERE id = ?").get(runId) as
      | { id: string; project_id: string }
      | undefined;
    if (!run) return badRequest("invalid_request", "The given run_id does not exist.");
    if (run.project_id !== id) return badRequest("invalid_request", "The given run_id is not a run of this project.");
  } else {
    runId = ulid();
    db.run("INSERT INTO run (id, project_id, label, input_hash, created_by, created_at) VALUES (?,?,?,?,?,?)", [
      runId,
      id,
      stageText(outputLocale, "s12", "transition.run_label"),
      "recorder",
      ctx.userId,
      now,
    ]);
  }

  const rowId = ulid();
  // ADR-0153 — snapshot the S12 proposal as the human saw it, BEFORE the decision lands.
  const reviewSnapshot = captureReviewSnapshot("transition", id);
  db.transaction(() => {
    db.run(
      `INSERT INTO venture_transition_decision
         (id, run_id, project_id, review_cycle, decision, decided_by, decided_at, rationale, learning_capture, tranche_condition, core_handoff, divest_plan, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        rowId,
        runId,
        id,
        cycle,
        decision,
        DECIDED_BY,
        now,
        rationale,
        learningCapture || null,
        recordColumn === "tranche_condition" ? recordValue : null,
        recordColumn === "core_handoff" ? recordValue : null,
        recordColumn === "divest_plan" ? recordValue : null,
        now,
      ],
    );
    logDataAccess(db, {
      userId: ctx.userId,
      tableKey: "venture_transition_decision",
      recordRef: `${id}:${cycle}:${decision}`,
      projectId: id,
      action: "write",
      at: now,
      ip: resolveClientIdentity(request).ip,
    });
    appendAudit(db, {
      actor: ctx.userId,
      action: "venture_transition_decision.recorded",
      target: `${id}:${cycle} decision=${decision} decided_by=${DECIDED_BY}`,
      now,
    });
  })();
  // ADR-0153 — human_final review row: a side effect of THIS human POST only.
  recordHumanFinalReview(reviewSnapshot, ctx.userId, decision);
  // F-3: the same human POST also closes the S12 stage-artifact reviews.
  recordHumanFinalForStageArtifacts("S12", id, ctx.userId, decision);

  return ok(
    {
      id: rowId,
      project_id: id,
      review_cycle: cycle,
      decision,
      decided_by: DECIDED_BY,
      recorded_by: ctx.userId, // the recorder — run.created_by lineage, NOT the decider
      decided_at: now,
      rationale,
      learning_capture: learningCapture || null,
      tranche_condition: recordColumn === "tranche_condition" ? recordValue : null,
      core_handoff: recordColumn === "core_handoff" ? recordValue : null,
      divest_plan: recordColumn === "divest_plan" ? recordValue : null,
      run_id: runId,
      _localization: storedTextLocalization(
        outputLocale,
        outputLocale,
        ["/rationale", ...(learningCapture ? ["/learning_capture"] : []), ...(recordValue ? [`/${recordColumn}`] : [])],
        "human_edited",
      ),
    },
    201,
  );
}
