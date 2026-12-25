// 재분석 (re-run) — 분석 실패로 다시 진행하거나, 분석일이 오래되어 데이터를
// 갱신할 때 기존 analysis를 in_progress로 되돌리고 파이프라인을 새 버전으로
// 재실행한다. 버전은 append-only(버전 N+1)로 쌓이며 기존 버전은 유지된다.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../../lib/stage-prose.ts";
import { badRequest, fail, notFound, ok } from "../../../../../../lib/envelope.ts";
import { runSizingPipeline, cancelPendingDependents } from "../../../../../../lib/market-sizing-pipeline.ts";
import { markPropagationRerunStarted } from "../../../../../../lib/sizing-propagation.ts";
import { parseMarketGeographyInput } from "../../../../../../lib/market-geography.ts";
import { resolveExternalReference } from "../../../../../../lib/market-calibration.ts";
import {
  isLegacyIncompleteReference,
  LEGACY_REFERENCE_FAILURE_CODE,
  legacyIncompleteReferenceFields,
} from "../../../../../../lib/market-pinning.ts";
import { findActiveWaiver } from "../../../../../../lib/market-waiver.ts";
import { isActiveRun, markActiveRun, unmarkActiveRun } from "../../../../../../lib/market-sizing-active-runs.ts";
import { summarizeQueriesForAudit, validateSearchKeywords } from "../../../../../../lib/s1-search-assist.ts";

/**
 * Recovery rule: a row that looks active (`in_progress`, or a protected
 * `completed` + `rerun_in_progress=1` rerun) but is NOT in this process's
 * active-run registry is treated as abandoned by a process restart and
 * recovered immediately instead of returning `alreadyRunning` for minutes.
 *
 * This short grace only avoids racing a request that just wrote `started_at`
 * but has not marked the registry yet (pipeline start happens later in the
 * same handler). Rows that ARE active in this process, or rows started within
 * the grace window, keep the existing reuse behavior. Because the registry is
 * process-local, runs hosted by another process (e.g. watch:run's queue
 * worker) fall back to the time-based recovery in `market-sizing-pipeline.ts`.
 */
const ACTIVE_RUN_GRACE_SECONDS = 5;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Re-analysis requires the analyst role or higher.",
  });
  if (denied) return denied;
  const outputLocale = await resolveRequestLocale(request, ctx);
  const { id } = await params;
  const db = getDb();

  // 가치사슬 전파 (design §6.3, 결정 5 조각 1 ③) — 패널의 "반영" 버튼은 이 재분석을
  // `propagation_item_id`와 함께 부른다. 본문은 선택이고, 없으면 오늘과 똑같이 동작한다
  // (기존 호출자 호환). 갱신은 **사람이 시작한다** — 자동 재분석은 어디에도 없다.
  const body = (await request.json().catch(() => null)) as {
    propagation_item_id?: unknown;
    market_geography_change?: unknown;
    confirm_scope_change?: unknown;
    reason?: unknown;
    market_geography?: unknown;
    extra_queries?: unknown;
    evidence_mode?: unknown;
    evidence_mode_reason?: unknown;
  } | null;
  const propagationItemId = typeof body?.propagation_item_id === "string" ? body.propagation_item_id.trim() : "";
  // Phase 3 (design 2026-12-15-s1-search-source-acquisition D-9/D-10):
  // optional extra_queries (max 3, each <=120 chars, control chars stripped,
  // deduped). Omitted = existing behavior untouched; [] = clear stored keywords
  // on the next fresh run; invalid shapes -> 400. Raw keywords are never logged;
  // only a count + short hash summary is written to the audit log.
  const extraQueriesProvided = Boolean(
    body && Object.hasOwn(body, "extra_queries") && body.extra_queries !== undefined,
  );
  let extraQueries: string[] | null = null;
  if (extraQueriesProvided) {
    const checkedQueries = validateSearchKeywords(body?.extra_queries, {
      allowEmpty: true,
      code: "invalid_extra_queries",
    });
    if (!checkedQueries.ok) {
      return badRequest("invalid_extra_queries", checkedQueries.message);
    }
    extraQueries = checkedQueries.keywords;
  }
  // Default evidence acquisition mode (ADR-0235): standard unless the caller
  // explicitly requests lightweight with a non-empty reason. Unknown values and
  // un-reasoned lightweight requests are rejected. Existing clients that omit
  // the field get standard.
  let evidenceMode: "standard" | "lightweight" = "standard";
  let evidenceModeReason: string | null = null;
  if (body && body.evidence_mode !== undefined) {
    if (body.evidence_mode !== "standard" && body.evidence_mode !== "lightweight") {
      return badRequest("invalid_evidence_mode", 'evidence_mode must be "standard" or "lightweight".');
    }
    evidenceMode = body.evidence_mode;
    if (evidenceMode === "lightweight") {
      const rawReason = typeof body.evidence_mode_reason === "string" ? body.evidence_mode_reason.trim() : "";
      if (!rawReason) {
        return badRequest(
          "lightweight_reason_required",
          "Requesting a lightweight rerun requires a non-empty evidence_mode_reason.",
        );
      }
      // biome-ignore lint/suspicious/noControlCharactersInRegex: reject raw control characters in submitted evidence_mode_reason
      if (rawReason.length > 500 || /[\u0000-\u001f\u007f]/.test(rawReason)) {
        return badRequest("invalid_evidence_mode_reason", "evidence_mode_reason must be 500 characters or fewer.");
      }
      evidenceModeReason = rawReason;
    } else if (body.evidence_mode_reason !== undefined) {
      evidenceModeReason = null;
    }
  }
  // D-17/R-14 — rerun inherits the analysis geography; an explicit change needs
  // market_geography_change + confirm_scope_change:true + a non-empty reason.
  // "both"/arrays → 400 invalid_market_geography on every endpoint (D-20).
  let geographyChange: "domestic" | "global" | null = null;
  if (body && (body.market_geography_change !== undefined || body.market_geography !== undefined)) {
    const raw = body.market_geography_change !== undefined ? body.market_geography_change : body.market_geography;
    if (body.market_geography_change === undefined) {
      // Only the canonical field is accepted for a scope change; accept the
      // shorthand only when it is valid so both clients behave the same.
    }
    const parsed = parseMarketGeographyInput(raw);
    if (!parsed.ok) return badRequest(parsed.code, parsed.message);
    geographyChange = parsed.value;
  }
  let propagationItem: { id: string; analysis_id: string; state: string } | null = null;
  if (propagationItemId) {
    propagationItem = db
      .query("SELECT id, analysis_id, state FROM market_sizing_propagation WHERE id = ?")
      .get(propagationItemId) as { id: string; analysis_id: string; state: string } | null;
    // 없는 항목과 남의 분석 항목을 구분해 알리지 않는다(404-not-403 — api-spec 규칙).
    if (!propagationItem || propagationItem.analysis_id !== id) return notFound();
    if (propagationItem.state !== "open") {
      return fail(
        409,
        "propagation_item_closed",
        `This propagation item is already ${propagationItem.state} — nothing to start.`,
        { state: propagationItem.state },
      );
    }
  }

  const analysis = db
    .query(
      "SELECT id, status, industry_id, after_analysis_id, rerun_in_progress, market_geography, started_at, created_at, evidence_mode, evidence_review_state FROM market_sizing_analysis WHERE id = ?",
    )
    .get(id) as {
    id: string;
    status: string;
    industry_id: string;
    after_analysis_id: string | null;
    rerun_in_progress: number;
    market_geography: string | null;
    started_at: string | null;
    created_at: string | null;
    evidence_mode: string | null;
    evidence_review_state: string | null;
  } | null;
  if (!analysis) return notFound();
  const hasExtraQueriesColumn = (): boolean => {
    try {
      const cols = db.query("PRAGMA table_info(market_sizing_analysis)").all() as Array<{ name: string }>;
      return cols.some((c) => c.name === "extra_search_queries");
    } catch {
      return false;
    }
  };
  if (extraQueries !== null && !hasExtraQueriesColumn()) {
    return fail(503, "migration_pending", "Restart the server to apply pending migrations");
  }
  const now = new Date().toISOString();
  // Stale-run recovery: a row that looks active is only genuinely active when
  // THIS process is executing it (or it was started within the tiny grace
  // window). Otherwise a process restart abandoned it — heal it here with the
  // same system-actor audit the queue recovery writes, then fall through to the
  // normal rerun start in this request.
  const graceCutoff = new Date(Date.now() - ACTIVE_RUN_GRACE_SECONDS * 1000).toISOString();
  const startedAt = analysis.started_at ?? analysis.created_at;
  const pastGrace = typeof startedAt !== "string" || startedAt < graceCutoff;
  const inProgress = analysis.status === "in_progress";
  const rerunFlag = Boolean(analysis.rerun_in_progress);
  const awaitingEvidenceReview = analysis.evidence_review_state === "pending";
  const staleActiveRun =
    !isActiveRun(id) && pastGrace && (inProgress || rerunFlag) && !(awaitingEvidenceReview && !inProgress);
  if (staleActiveRun) {
    db.transaction(() => {
      if (inProgress) {
        const healed = db.run(
          `UPDATE market_sizing_analysis
           SET status = 'data_source_required', current_step = 0, completed_at = NULL,
               rerun_in_progress = 0, error_message = ?
           WHERE id = ? AND status = 'in_progress'
             AND COALESCE(started_at, created_at) < ?`,
          [stageText(outputLocale, "s1", "rerun.stale_recovered"), id, graceCutoff],
        );
        if (healed.changes > 0) {
          appendAudit(db, {
            actor: "market-sizing-queue",
            action: "market_sizing_analysis.queue_recover",
            target: id,
            now,
          });
        }
      } else if (rerunFlag) {
        // Protected rerun: keep status='completed' and existing versions intact.
        const healed = db.run(
          `UPDATE market_sizing_analysis
           SET rerun_in_progress = 0, error_message = NULL
           WHERE id = ? AND rerun_in_progress = 1
             AND COALESCE(started_at, created_at) < ?`,
          [id, graceCutoff],
        );
        if (healed.changes > 0) {
          appendAudit(db, {
            actor: "market-sizing-queue",
            action: "market_sizing_analysis.queue_recover",
            target: id,
            now,
          });
        }
      }
    })();
  }
  const storedGeography: "domestic" | "global" | null =
    analysis.market_geography === "domestic" || analysis.market_geography === "global"
      ? analysis.market_geography
      : null;
  // A pending human evidence review is a restart-safe checkpoint, not an
  // abandoned in_progress row. Surface it instead of resetting the analysis to
  // data_source_required or starting a second pipeline over the same review.
  if (awaitingEvidenceReview) {
    if (propagationItem) db.transaction(() => markItemStarted(now))();
    return ok(
      {
        analysis_id: id,
        status: analysis.status,
        reused: true,
        awaiting_evidence_review: true,
        market_geography: storedGeography,
        evidence_mode: analysis.evidence_mode ?? "standard",
      },
      200,
      { alreadyAwaitingEvidenceReview: true },
    );
  }
  // 항목 전이(`open → rerun_started`) + 감사 — 호출하는 쪽이 트랜잭션을 소유한다.
  const markItemStarted = (when: string) => {
    if (!propagationItem) return;
    markPropagationRerunStarted(db, propagationItem.id, id);
    appendAudit(db, {
      actor: ctx.userId,
      action: "market_sizing_propagation.rerun_started",
      target: propagationItem.id,
      now: when,
    });
  };
  // **조기 반환 경로도 항목을 전이한다.** 이미 실행·대기 중인 분석의 저장이 곧 이
  // 항목을 닫으므로(`completeAndChainPropagation`는 `rerun_started`만 닫는다), 여기서
  // 열어 두면 항목은 영영 열린 채 남아 패널에서 사라지지 않는다(재분석 중 = 사실).
  // 새 오류 코드로 거절하지 않는 이유: 사용자가 할 수 있는 일이 "무시"밖에 없어지고,
  // 애초에 데이터는 이 실행으로 실제 갱신된다.
  const reuseStarted = () => {
    if (!propagationItem) return;
    db.transaction(() => markItemStarted(now))();
  };
  // 조기 반환(reuse) 경로 (in_progress / pending / rerun_in_progress=1): 진행·대기·
  // 보호 재분석 중인 분석에 다른 명시 지리를 보내거나, 저장 NULL(레거시)에 명시
  // 지리를 보내면 409로 막는다(진행 중 범위 변경·무시 없음, 쓰기·감사 없음 — D-16).
  // 복구된 stale 행은 이 경로를 지나지 않으므로 일반 검증(범위 변경 확인+사유)을 받는다.
  if ((!staleActiveRun && (inProgress || rerunFlag)) || analysis.status === "pending") {
    if (geographyChange !== null && geographyChange !== storedGeography) {
      return fail(
        409,
        "active_analysis_geography_mismatch",
        "An active analysis for this industry already exists with a different market_geography.",
        {
          analysis_id: id,
          stored_market_geography: storedGeography,
          requested_market_geography: geographyChange,
          status: analysis.status,
        },
      );
    }
    reuseStarted();
    if (analysis.status === "in_progress") {
      return ok({ analysis_id: id, status: "in_progress", reused: true, market_geography: storedGeography }, 200, {
        alreadyRunning: true,
      });
    }
    if (analysis.status === "pending") {
      // 대기 중인 연계 분석을 rerun으로 띄워넘을 수 없다 — 앵커 완료 후 직렬 시작이 계약이다.
      return ok({ analysis_id: id, status: "pending", reused: true, market_geography: storedGeography }, 200, {
        alreadyQueued: true,
      });
    }
    // 보호 모드 재분석 도중엔 status가 'completed'로 그대로 남아 in_progress/pending
    // 체크를 통과한다 — 이 플래그를 따로 보지 않으면 같은 분석에 두 번째 파이프라인
    // 실행이 겹쳐 붙어(current_step 경쟁, 버전 중복) 돌아갈 수 있다.
    return ok({ analysis_id: id, status: "completed", reused: true, market_geography: storedGeography }, 200, {
      alreadyRunning: true,
    });
  }
  // 저장 범위 보유 시 변경은 기존 확인+사유 계약 유지. 레거시 NULL + 명시 범위는
  // 확인·사유 없이 최초 선언으로 영속화한다(값이 "global"이어도 저장 — D-16).
  const effectiveChange =
    storedGeography !== null && geographyChange !== null && geographyChange !== storedGeography
      ? geographyChange
      : null;
  if (effectiveChange) {
    const confirm = body?.confirm_scope_change === true;
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!confirm || !reason) {
      return badRequest(
        "scope_change_requires_confirmation",
        "Changing market_geography requires confirm_scope_change: true and a non-empty reason.",
      );
    }
  }
  const explicitDeclaration = storedGeography === null ? geographyChange : null;

  // D-4/D-5 (design 2026-12-15) — legacy incomplete active reference pre-blocks
  // before cancelPendingDependents/state writes. A matching human
  // reference_conflict waiver (subject = reference id or label) allows the rerun.
  const activeReference = resolveExternalReference(db, analysis.industry_id);
  if (activeReference && isLegacyIncompleteReference(activeReference)) {
    const waiverNow = new Date().toISOString();
    let referenceWaiver: ReturnType<typeof findActiveWaiver> = null;
    for (const subjectKey of [activeReference.id, activeReference.source_label]) {
      if (!subjectKey) continue;
      referenceWaiver = findActiveWaiver(db, {
        industryId: analysis.industry_id,
        analysisId: id,
        scope: "reference_conflict",
        subjectKey,
        now: waiverNow,
      });
      if (referenceWaiver) break;
    }
    if (!referenceWaiver) {
      const missingFields = legacyIncompleteReferenceFields(activeReference);
      const detailGeography = geographyChange ?? storedGeography ?? "global";
      return fail(
        409,
        LEGACY_REFERENCE_FAILURE_CODE,
        stageText(outputLocale, "s1", "rerun.legacy_reference_incomplete", { label: activeReference.source_label }),
        {
          reference_id: activeReference.id,
          reference_label: activeReference.source_label,
          missing_fields: missingFields,
          geography: detailGeography,
        },
      );
    }
  }

  // 루트 재분석 시작 시 이전 세대의 대기 연계는 모두 취소한다(백엔드 패널 P1-4 —
  // 좀비 대기 방지). 재분석 완료 후 사용자가 모달에서 다시 선택한다.
  cancelPendingDependents(db, id, stageText(outputLocale, "s1", "rerun.cancel_pending"));

  // ADR-0131 — 이미 완료된 분석을 재분석할 때는 status/completed_at을 건드리지
  // 않는다. 재분석 도중이나 실패 시에도 "최신 완료 버전" 조회 쿼리(전부
  // status='completed' 기준)가 계속 기존(좋은) 버전을 가리키게 하기 위함이다.
  // 진행 상태는 별도의 rerun_in_progress 플래그로만 추적한다 — 파이프라인이
  // 신뢰할 수 있는 결과를 낼 때만(market-sizing-pipeline.ts) status/completed_at을
  // 새 버전으로 "교체"한다. 완료된 적 없는(failed, 버전 없음) 분석은 보호할
  // 기존 데이터가 없으므로 기존 방식(즉시 in_progress 전환)을 유지한다.
  const protectPriorVersion = analysis.status === "completed";
  // 분석 상태 변경·항목 전이(`open → rerun_started`)·감사는 **한 트랜잭션**이다 —
  // "항목은 재분석 중인데 분석은 시작되지 않은" 상태가 남지 않는다.
  db.transaction(() => {
    if (protectPriorVersion) {
      // current_step도 0으로 되돌린다 — 안 그러면 지난 실행에서 8(완료)로 남아있던
      // 값이 이번 재분석 진행률로 잘못 읽힌다(1단계가 실제로 advance()를 부를
      // 때까지 "8/8"로 보이는 구간이 생김). status/completed_at과 달리
      // current_step은 진행률 표시에만 쓰여 보호할 이유가 없다.
      db.run(
        "UPDATE market_sizing_analysis SET rerun_in_progress = 1, error_message = NULL, started_at = ?, current_step = 0, evidence_mode = ?, evidence_mode_reason = ?, evidence_review_state = NULL WHERE id = ?",
        [now, evidenceMode, evidenceModeReason, id],
      );
    } else {
      // D-11 — data_source_required (and other non-completed states) start a
      // fresh run with the needs-data error_message cleared.
      db.run(
        "UPDATE market_sizing_analysis SET status = 'in_progress', current_step = 0, completed_at = NULL, started_at = ?, error_message = NULL, evidence_mode = ?, evidence_mode_reason = ?, evidence_review_state = NULL WHERE id = ?",
        [now, evidenceMode, evidenceModeReason, id],
      );
    }
    if (explicitDeclaration) {
      db.run(
        "UPDATE market_sizing_analysis SET market_geography = ?, market_geography_declared_at = ?, market_geography_declared_by = ? WHERE id = ?",
        [explicitDeclaration, now, ctx.userId, id],
      );
      appendAudit(db, {
        actor: ctx.userId,
        action: "market_sizing_analysis.scope_declared_explicit",
        target: `${id}#market-geography:null->${explicitDeclaration}`,
        now,
      });
    } else if (effectiveChange) {
      db.run("UPDATE market_sizing_analysis SET market_geography = ? WHERE id = ?", [effectiveChange, id]);
      appendAudit(db, {
        actor: ctx.userId,
        action: "market_sizing_analysis.scope_changed",
        target: `${id}#market-geography:${storedGeography}->${effectiveChange}`,
        now,
      });
    }
    // Locale is request state, not version state: the rerun captures the
    // requester's resolved locale so the detached pipeline never guesses.
    db.run("UPDATE market_sizing_analysis SET output_locale = ? WHERE id = ?", [outputLocale, id]);
    if (extraQueries !== null) {
      db.run("UPDATE market_sizing_analysis SET extra_search_queries = ? WHERE id = ?", [
        extraQueries.length > 0 ? JSON.stringify(extraQueries) : null,
        id,
      ]);
      const summary = summarizeQueriesForAudit(extraQueries);
      appendAudit(db, {
        actor: ctx.userId,
        action: "market_sizing_analysis.extra_queries",
        target: `${id}#extra_queries:n${summary.count}:${summary.hash}`,
        now,
      });
    }
    if (propagationItem) markItemStarted(now);
    appendAudit(db, {
      actor: ctx.userId,
      action: "market_sizing_analysis.evidence_mode",
      target: `${id}#evidence_mode:${evidenceMode}`,
      now,
    });
    appendAudit(db, { actor: ctx.userId, action: "market_sizing_analysis.rerun", target: id, now });
  })();

  // 이 프로세스에서 실행 중임을 등록한 뒤 파이프라인을 기동한다. 재시작으로
  // 프로세스가 비워지면 rerun 엔드포인트가 즉시 회수할 수 있다.
  markActiveRun(id);
  void runSizingPipeline(db, id)
    .catch((err) => {
      console.error("market-sizing pipeline rerun failed:", err);
      // Defense in depth: see analyses/route.ts POST for rationale.
      try {
        if (protectPriorVersion) {
          // status/completed_at은 손대지 않는다 — 이전 완료 버전이 계속 "최신"으로 보인다.
          db.run("UPDATE market_sizing_analysis SET rerun_in_progress = 0, error_message = ? WHERE id = ?", [
            (err instanceof Error ? err.message : String(err)).slice(0, 2000),
            id,
          ]);
        } else {
          db.run(
            "UPDATE market_sizing_analysis SET status = 'failed', error_message = ? WHERE id = ? AND status = 'in_progress'",
            [(err instanceof Error ? err.message : String(err)).slice(0, 2000), id],
          );
        }
      } catch (dbErr) {
        console.error("market-sizing pipeline: failed to mark analysis failed:", dbErr);
      }
    })
    .finally(() => {
      unmarkActiveRun(id);
    });

  return ok(
    {
      analysis_id: id,
      status: protectPriorVersion ? "completed" : "in_progress",
      market_geography: geographyChange ?? storedGeography,
      evidence_mode: evidenceMode,
    },
    200,
    {
      rerun: true,
      rerunInProgress: protectPriorVersion,
    },
  );
}
