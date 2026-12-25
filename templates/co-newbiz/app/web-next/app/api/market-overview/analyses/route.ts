// Market-sizing analyses — create a new industry analysis that runs the
// systematic-market-sizing pipeline (POST, analyst+; the pipeline itself runs
// async so the UI can show the "분석 중" state), and list recent analyses.
import { getDb } from "../../../../../../db/client.ts";
import { ulid } from "../../../../../../db/lib/ulid.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { badRequest, fail, ok } from "../../../../lib/envelope.ts";
import { runSizingPipeline, resolveQueueRoot } from "../../../../lib/market-sizing-pipeline.ts";
import { parseKsicInput } from "../../../../lib/ksic.ts";
import { INDUSTRY_NAME_MAX_LENGTH, stripCitationMarkers } from "../../../../lib/value-chain-proposals.ts";
import { parseMarketGeographyInput } from "../../../../lib/market-geography.ts";
import { buildAnalysisDataState } from "../../../../lib/s1-grounding.ts";
import { inspectAnalysisQuarantine } from "../../../../lib/s1-quarantine.ts";
import { validateExplicitNameEn } from "../../../../lib/industry-name-en.ts";
import {
  NAME_EN_LLM_FILL_ACTION,
  NAME_EN_SET_ACTION,
  nameEnAuditTarget,
  suggestIndustryNameEn,
} from "../../../../lib/industry-name-en-suggest.ts";

const LINKED_RELATIONS = ["전방", "전전방", "후방", "후후방"];

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const db = getDb();
  const rows = db
    .query(
      `SELECT a.id, a.status, a.current_step, a.created_at, a.completed_at,
              a.after_analysis_id, a.linked_relation, a.started_at, a.error_message,
              a.market_geography, a.market_geography_declared_at,
              a.evidence_mode, a.evidence_mode_reason, a.evidence_review_state,
              i.id AS industry_id, i.name_ko, i.ksic_code
       FROM market_sizing_analysis a JOIN md_industry i ON i.id = a.industry_id
       ORDER BY a.created_at DESC`,
    )
    .all() as Array<{
    id: string;
    status: string;
    error_message: string | null;
  }>;
  const analyses = rows.map((row) => {
    const inv = inspectAnalysisQuarantine(db, row.id);
    const latestGrounded = inv?.latestGroundedVersionNo ?? null;
    const hasGrounded = inv ? inv.grounded.length > 0 : false;
    return {
      ...row,
      // D-9: latest_version counts active externally grounded versions only.
      latest_version: latestGrounded,
      data_state: buildAnalysisDataState({
        status: row.status,
        errorMessage: row.error_message,
        hasGroundedVersions: hasGrounded,
        latestGroundedVersionNo: latestGrounded,
        invalidatedVersions: inv?.invalidatedCount ?? 0,
      }),
    };
  });
  return ok({ analyses }, 200, { count: analyses.length });
}

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "New industry-analysis creation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const outputLocale = await resolveRequestLocale(request, ctx);

  let body: {
    name_ko?: string;
    name_en?: unknown;
    ksic_code?: string;
    after_analysis_id?: string;
    linked_relation?: string;
    market_geography?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return badRequest("invalid_json", "Request body must be JSON.");
  }
  // D-17/D-20 — market_geography is REQUIRED on a new analysis: missing →
  // 400 market_geography_required; "both"/array/other → 400 invalid_market_geography.
  const geography = parseMarketGeographyInput(body.market_geography);
  if (!geography.ok) return badRequest(geography.code, geography.message);
  // 산업명은 저장·표시용 식별자 — LLM 제안 등에서 붙은 인용 표기([2] 등)가
  // 섞여 들어오지 않도록 저장 전에 제거한다(사용자 리포트, 2026-09-16).
  const rawName = typeof body.name_ko === "string" ? body.name_ko.trim() : "";
  if (rawName.length > INDUSTRY_NAME_MAX_LENGTH) {
    return badRequest("name_too_long", `Industry name must be ${INDUSTRY_NAME_MAX_LENGTH} characters or fewer.`);
  }
  const nameKo = rawName ? stripCitationMarkers(rawName) : undefined;
  if (!nameKo) return badRequest("name_required", "Industry name (name_ko) is required.");
  const ksic = parseKsicInput(body.ksic_code);
  if (!ksic.ok) return badRequest("invalid_ksic_code", ksic.reason);
  const ksicCode = ksic.code;
  // Optional explicit English name; null/absent/blank → suggested automatically when a new
  // industry row is created (design 2026-12-15-industry-name-en-auto).
  let explicitNameEn: string | null = null;
  if (
    body.name_en !== undefined &&
    body.name_en !== null &&
    !(typeof body.name_en === "string" && !body.name_en.trim())
  ) {
    const checked = validateExplicitNameEn(body.name_en);
    if (!checked.ok) return badRequest("invalid_name_en", checked.reason);
    explicitNameEn = checked.value;
  }

  // 직렬 큐 앵커(설계 2026-09-13) — 재분석 모달에서 연계 산업을 고르면
  // after_analysis_id(재분석 중인 대상)에 채워 온다. 대상이 in_progress면
  // pending으로 대기시키고 완료 후 한 건씩 자동 시작된다.
  const afterId = body.after_analysis_id?.trim() || null;
  const linkedRelation = body.linked_relation?.trim() || null;
  if (linkedRelation && !LINKED_RELATIONS.includes(linkedRelation)) {
    return badRequest(
      "invalid_relation",
      "linked_relation must be one of: forward | forward-plus-forward | backward | backward-plus-backward.",
    );
  }

  const db = getDb();
  const now = new Date().toISOString();

  // One active analysis per industry: reuse an existing one (name-based dedup)
  // instead of stacking — a supplied KSIC code is applied to that industry
  // (fill-or-update), never silently dropped.
  let industry = db.query("SELECT id, ksic_code FROM md_industry WHERE name_ko = ?").get(nameKo) as {
    id: string;
    ksic_code: string | null;
  } | null;
  if (!industry) {
    const id = ulid();
    // name_en is NOT NULL: the Korean name stays the deterministic fallback when no explicit
    // value was given and the suggestion is unavailable (no LLM, failure, unusable output).
    let nameEn = nameKo;
    let nameEnAudit: string | null = null;
    if (explicitNameEn) {
      nameEn = explicitNameEn;
      nameEnAudit = NAME_EN_SET_ACTION;
    } else {
      const suggestion = await suggestIndustryNameEn(nameKo);
      if (suggestion.nameEn) {
        nameEn = suggestion.nameEn;
        if (suggestion.source === "llm") nameEnAudit = NAME_EN_LLM_FILL_ACTION;
      }
    }
    try {
      // ksic_code is nullable (ADR-0111): no code → NULL ("미지정"), never a
      // fabricated placeholder. The UNIQUE index still guards real collisions.
      db.run(
        "INSERT INTO md_industry (id, ksic_code, naics_code, isic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?,?,?)",
        [id, ksicCode, null, null, nameKo, nameEn, now],
      );
      if (nameEnAudit) {
        appendAudit(db, {
          actor: ctx.userId,
          action: nameEnAudit,
          target: nameEnAuditTarget(id, nameEn),
          now,
        });
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("UNIQUE")) {
        return fail(
          409,
          "code_in_use",
          `KSIC code ${ksicCode} is already assigned to another industry. Verify the existing industry via inline edit.`,
        );
      }
      throw err;
    }
    industry = { id, ksic_code: ksicCode };
  }
  const pendingKsicUpdate = Boolean(industry && ksicCode && industry.ksic_code !== ksicCode);
  // Applied only once the request is accepted (reuse match or new insert) so a
  // 409 reuse-scope mismatch performs no writes at all (D-18).
  const applyKsicUpdate = () => {
    if (!pendingKsicUpdate || !industry) return null;
    try {
      db.run("UPDATE md_industry SET ksic_code = ? WHERE id = ?", [ksicCode, industry.id]);
    } catch (err) {
      if (err instanceof Error && err.message.includes("UNIQUE")) {
        return fail(409, "code_in_use", `KSIC code ${ksicCode} is already assigned to another industry.`);
      }
      throw err;
    }
    return null;
  };

  // 앵커 검증 — 존재, 순환/깊이, 자기 참조 금지, 실패 앵커/루트에는 큐잉 금지
  // (D-19). pending 앵커는 큐 루트로 펼쳐 pending 형제로 등록한다(기존 409 대체).
  let anchor: {
    id: string;
    status: string;
    industry_id: string;
    rerun_in_progress: number;
    after_analysis_id: string | null;
  } | null = null;
  let queueRoot: {
    rootId: string;
    rootStatus: string;
    rootRerunInProgress: number;
    rootIndustryId: string;
    depth: number;
  } | null = null;
  if (afterId) {
    anchor = db
      .query(
        "SELECT id, status, industry_id, rerun_in_progress, after_analysis_id FROM market_sizing_analysis WHERE id = ?",
      )
      .get(afterId) as {
      id: string;
      status: string;
      industry_id: string;
      rerun_in_progress: number;
      after_analysis_id: string | null;
    } | null;
    if (!anchor) return badRequest("anchor_not_found", "The preceding analysis (after_analysis_id) was not found.");
    queueRoot = resolveQueueRoot(db, afterId);
    if (!queueRoot) return badRequest("anchor_cycle", "The preceding-analysis link is cyclic or too deep.");
    if (anchor.industry_id === industry.id || queueRoot.rootIndustryId === industry.id)
      return badRequest("anchor_self", "The preceding analysis targets the same industry.");
    if (
      anchor.status === "failed" ||
      queueRoot.rootStatus === "failed" ||
      anchor.status === "data_source_required" ||
      queueRoot.rootStatus === "data_source_required"
    )
      return fail(
        409,
        "anchor_not_ready",
        "The preceding analysis is not ready — complete a re-analysis with an external source before adding linked industries.",
      );
  }

  // One active analysis per industry: reuse an existing in_progress, queued
  // (pending), or protected re-analysis (completed + rerun_in_progress=1) row
  // instead of stacking duplicates (D-18). A matching market_geography is
  // required; a different or NULL stored geography blocks with 409.
  const reuseOrMismatch = (
    row: { id: string; market_geography: string | null; status: string },
    meta: Record<string, unknown>,
  ) => {
    if (row.market_geography !== geography.value) {
      return fail(
        409,
        "active_analysis_geography_mismatch",
        "An active analysis for this industry already exists with a different market_geography.",
        {
          analysis_id: row.id,
          stored_market_geography: row.market_geography,
          requested_market_geography: geography.value,
          status: row.status,
        },
      );
    }
    const ksicErr = applyKsicUpdate();
    if (ksicErr) return ksicErr;
    return ok({ analysis_id: row.id, reused: true, market_geography: row.market_geography }, 200, meta);
  };
  const existing = db
    .query(
      "SELECT id, market_geography, status FROM market_sizing_analysis WHERE industry_id = ? AND status IN ('in_progress', 'evidence_review_required')",
    )
    .get(industry.id) as { id: string; market_geography: string | null; status: string } | null;
  if (existing) return reuseOrMismatch(existing, { status: "in_progress" });
  const existingPending = db
    .query(
      "SELECT id, market_geography, status FROM market_sizing_analysis WHERE industry_id = ? AND status = 'pending' ORDER BY created_at ASC LIMIT 1",
    )
    .get(industry.id) as { id: string; market_geography: string | null; status: string } | null;
  if (existingPending) return reuseOrMismatch(existingPending, { status: "pending" });
  const existingRerun = db
    .query(
      "SELECT id, market_geography, status FROM market_sizing_analysis WHERE industry_id = ? AND status = 'completed' AND rerun_in_progress = 1 ORDER BY created_at DESC LIMIT 1",
    )
    .get(industry.id) as { id: string; market_geography: string | null; status: string } | null;
  if (existingRerun) return reuseOrMismatch(existingRerun, { status: "completed", rerunInProgress: true });

  // Anchor states: a busy queue root (in_progress/pending, or protected
  // re-analysis) or an active group member queues the new analysis ('pending')
  // as a sibling of the queue root (flatten); a completed idle root just runs
  // immediately (anchor kept for provenance).
  const rootId = queueRoot?.rootId ?? afterId;
  const rootBusy =
    queueRoot !== null &&
    (queueRoot.rootStatus === "in_progress" ||
      queueRoot.rootStatus === "pending" ||
      queueRoot.rootStatus === "evidence_review_required" ||
      (queueRoot.rootStatus === "completed" && queueRoot.rootRerunInProgress === 1));
  const groupBusy =
    queueRoot !== null &&
    db
      .query(
        `SELECT 1 AS busy FROM market_sizing_analysis
          WHERE after_analysis_id = ?
            AND (status IN ('pending','in_progress','evidence_review_required') OR (status = 'completed' AND rerun_in_progress = 1))
          LIMIT 1`,
      )
      .get(queueRoot.rootId) !== null;
  const queued = anchor !== null && (rootBusy || groupBusy);
  const ksicErr = applyKsicUpdate();
  if (ksicErr) return ksicErr;
  const analysisId = ulid();
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, after_analysis_id, linked_relation, market_geography, output_locale, evidence_mode)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      analysisId,
      industry.id,
      queued ? "pending" : "in_progress",
      0,
      "1.1.0",
      ctx.userId,
      now,
      rootId,
      linkedRelation,
      geography.value,
      outputLocale,
      "standard",
    ],
  );
  appendAudit(db, {
    actor: ctx.userId,
    action: "market_sizing_analysis.create",
    target: analysisId,
    now,
  });

  if (queued) {
    // 대기 등록 — 파이프라인을 지금 돌리지 않는다(202). 앵커(대상 재분석) 완료
    // 훅이 직렬 큐에서 한 건씩 시작한다. 훅이 동작하지 않은 잔여 대기는
    // watch:run 회수 패스가 담당한다.
    return ok({ analysis_id: analysisId, reused: false, deferred: true, after_analysis_id: rootId }, 202, {
      status: "pending",
    });
  }

  // Fire-and-forget: the pipeline advances current_step and flips the status
  // to 'completed' when done, so the UI can poll the "분석 중" state.
  void runSizingPipeline(db, analysisId).catch((err) => {
    console.error("market-sizing pipeline failed:", err);
    // Defense in depth: the pipeline itself marks the row 'failed' on error,
    // but if the failure happened before it could write (e.g. DB connection
    // failure), this catch is the last chance to avoid a stuck 'in_progress' row.
    try {
      db.run(
        "UPDATE market_sizing_analysis SET status = 'failed', error_message = ? WHERE id = ? AND status = 'in_progress'",
        [(err instanceof Error ? err.message : String(err)).slice(0, 2000), analysisId],
      );
    } catch (dbErr) {
      console.error("market-sizing pipeline: failed to mark analysis failed:", dbErr);
    }
  });

  return ok({ analysis_id: analysisId, reused: false, market_geography: geography.value }, 201, {
    status: "in_progress",
  });
}
