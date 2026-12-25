// execution-job-handlers.ts — 병렬 실행 계층의 어댑터 레지스트리 (design
// 2026-09-19-sim-engine-runtime-separation §3). 기능은 이곳에 핸들러를
// 등록하고, 워커(scripts/co-newbiz/job-worker.ts)가 kind로 해석해 실행한다.
// 계층 코어(lib/execution-jobs.ts)는 여기 몰라야 한다 — 의존 방향이 어댑터 →
// 코어로 단방향이다(비순환).
import type { Db, ExecutionJobRow, ResourceClass } from "./execution-jobs.ts";
import { NonRetryableJobError } from "./execution-jobs.ts";
import { isLlmRateLimitReason, llmBreakerState } from "./llm-breaker.ts";
import { normalizeOutputLocale, scheduledOutputLocale } from "./output-locale.ts";
import { LOCALIZATION_JOB_KIND, runLocalizeArtifact } from "./localization/job.ts";

export interface ExecutionJobContext {
  db: Db;
  job: ExecutionJobRow;
}

export interface ExecutionJobHandler {
  resourceClass: ResourceClass;
  /** 작업별 타임아웃(초) — 미지정 시 작업 행의 timeout_sec을 따른다. */
  timeoutSec?: number;
  run: (payload: unknown, ctx: ExecutionJobContext) => Promise<unknown>;
}

const HANDLERS = new Map<string, ExecutionJobHandler>();

export function registerExecutionJobHandler(kind: string, handler: ExecutionJobHandler): void {
  HANDLERS.set(kind, handler);
}

export function getExecutionJobHandler(kind: string): ExecutionJobHandler | undefined {
  return HANDLERS.get(kind);
}

export function registeredJobKinds(): string[] {
  return [...HANDLERS.keys()].sort();
}

/** `market-sizing.rerun` 페이로드 — 일괄 반영이 항목 id 목록과 기준 버전을 함께 싣는다(§6.6). */
export interface MarketSizingRerunPayload {
  analysisId?: string;
  /** 이 실행이 반영하는 전파 항목(단건 `/rerun`은 비어 있다 — 오늘과 동작 동일). */
  propagationItemIds?: string[];
  /** 제출 시점의 최신 버전 번호 — 재시도 멱등성 판정의 기준값(§6.6 6). */
  expectedLatestVersionNo?: number | null;
  batchId?: string;
  /** Submitter's locale captured at enqueue time (JSON round-trip string). */
  outputLocale?: string;
}

/** 핸들러가 남기는 결과 — 스킵도 성공(작업 큐가 재시도하지 않는다). */
export interface MarketSizingRerunResult {
  analysisId: string;
  latestVersion: number | null;
  /** `already_running`(산업별 잠금) / `already_queued`(직렬 큐) / `already_saved`(재시도 멱등). */
  skipped?: "already_running" | "already_queued" | "already_saved";
  propagationItems?: string[];
  batchId?: string;
}

const latestVersionNo = (db: Db, analysisId: string): number | null =>
  (
    db.query("SELECT MAX(version_no) AS m FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as
      | { m: number | null }
      | undefined
  )?.m ?? null;

// ── 증명용 1종 어댑터 — S1 산업 재분석 ─────────────────────────────
// 재분석 라우트(rerun/route.ts)와 동일한 ADR-0131 보호 모드 진입을 따른다:
// 완료 분석은 status/completed_at을 건드리지 않고 rerun_in_progress·
// current_step만 조작해 기존 완료 버전을 보호한다.
//
// §6.6 지연 조각 ②·④(조건부 잠금·멱등 재시도)와 ④(429)를 이 핸들러가 소유한다:
//   1. **차단기** — 제공사가 429를 되돌려주는 동안(`llm_call_log`의 최근 429 3건/10분,
//      `lib/llm-breaker.ts`) 파이프라인을 기동하지 않는다. 재시도해도 같은 결과이므로
//      `NonRetryableJobError`로 확정 실패시킨다(즉시 재큐 = 같은 429를 다시 맞는 것).
//   2. **멱등 재시도** — 페이로드의 `expectedLatestVersionNo`보다 큰 버전이 이미 저장돼
//      있으면 이전 시도가 저장(과 항목 전이)까지 끝낸 것이다. 파이프라인을 다시 돌리지
//      않고 작업만 성공 처리한다 — 재시도가 버전을 하나 더 만들지 않는다.
//   3. **산업별 잠금** — 진입 플래그를 **조건부 UPDATE**로만 켠다(설계 §6.6 3:
//      `WHERE id = ? AND status <> 'in_progress' AND rerun_in_progress = 0`). 바뀐 행이
//      0개면 이미 다른 작업이 이 분석을 실행 중이므로 `already_running`으로 정상 종료한다
//      (실패 아님, 재시도 안 함). 분석 행 하나가 곧 산업별 잠금이다.
//   4. **429 실패 기록** — 파이프라인은 결정 2의 정지 경로로 항목에 `last_error`를 남긴다
//      (`recordPropagationFailure`). 핸들러는 그 사유가 429를 가리키면 재시도 불가로 올린다.
registerExecutionJobHandler("market-sizing.rerun", {
  resourceClass: "llm",
  timeoutSec: 1800,
  async run(payload, { db }) {
    const { analysisId, expectedLatestVersionNo, propagationItemIds, batchId, outputLocale } = (payload ??
      {}) as MarketSizingRerunPayload;
    if (!analysisId || typeof analysisId !== "string") throw new Error("payload.analysisId is required.");

    const analysis = db
      .query("SELECT id, status, rerun_in_progress, output_locale FROM market_sizing_analysis WHERE id = ?")
      .get(analysisId) as
      | { id: string; status: string; rerun_in_progress: number; output_locale: string | null }
      | undefined;
    if (!analysis) throw new Error(`market_sizing_analysis ${analysisId} was not found.`);

    const result = (skipped?: MarketSizingRerunResult["skipped"]): MarketSizingRerunResult => ({
      analysisId,
      latestVersion: latestVersionNo(db, analysisId),
      ...(skipped ? { skipped } : {}),
      ...(propagationItemIds ? { propagationItems: propagationItemIds } : {}),
      ...(batchId ? { batchId } : {}),
    });

    // (2) 멱등 재시도 — 이전 시도가 이미 저장했다(그 트랜잭션이 항목도 닫았다).
    if (typeof expectedLatestVersionNo === "number") {
      const latest = latestVersionNo(db, analysisId);
      if (latest !== null && latest > expectedLatestVersionNo) return result("already_saved");
    }

    // 대기(pending)는 직렬 큐가 소유한다 — 작업 큐가 가로채면 같은 분석에 두 실행이 겹친다.
    if (analysis.status === "pending") return result("already_queued");
    if (analysis.status === "in_progress") return result("already_running");

    // (3) 차단기 — 열려 있으면 파이프라인을 기동하지 않는다. 잠금을 잡기 **전**에 본다:
    // 잠근 뒤에 던지면 진행 플래그가 켜진 채 남아 그 산업이 영영 실행 중으로 보인다.
    // 이미 끝난 재시도(위의 두 스킵)는 차단기와 무관하게 성공으로 접힌다.
    const breaker = llmBreakerState(db);
    if (breaker.open) {
      throw new NonRetryableJobError(
        `LLM rate limited — the provider breaker is open (${breaker.rate_limit_failures} rate-limit failures in the last ${breaker.window_sec}s). Retry the batch in ${breaker.retry_after_sec}s.`,
      );
    }

    // (4) 조건부 잠금 — 읽기와 쓰기 사이에 다른 작업이 잡았으면 changes가 0이다.
    // Locale은 enqueue 시점에 payload에 캡처되어 있고, 없으면(스케줄/레거시 작업)
    // 이전 분석의 source locale → defaultLocale 순으로 떨어진다 (ADR-0230 §4.2).
    const requestedLocale = normalizeOutputLocale(outputLocale) ?? scheduledOutputLocale(analysis.output_locale);
    const now = new Date().toISOString();
    const lock =
      analysis.status === "completed"
        ? db.run(
            "UPDATE market_sizing_analysis SET rerun_in_progress = 1, error_message = NULL, current_step = 0, started_at = ?, output_locale = ? WHERE id = ? AND status = 'completed' AND rerun_in_progress = 0",
            [now, requestedLocale, analysisId],
          )
        : db.run(
            "UPDATE market_sizing_analysis SET status = 'in_progress', current_step = 0, completed_at = NULL, started_at = ?, error_message = NULL, output_locale = ? WHERE id = ? AND status IN ('failed', 'data_source_required') AND rerun_in_progress = 0",
            [now, requestedLocale, analysisId],
          );
    if (lock.changes !== 1) return result("already_running");

    const { runSizingPipeline } = await import("./market-sizing-pipeline.ts");
    try {
      await runSizingPipeline(db, analysisId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // (5) 429 — 파이프라인이 이미 항목에 사유를 남겼다(결정 2). 재시도는 같은 429다.
      if (isLlmRateLimitReason(message)) {
        throw new NonRetryableJobError(`LLM rate limited — ${message}`);
      }
      throw err;
    }
    return result();
  },
});

// ADR-0230 / design 2026-12-16-llm-output-locale §9.2-§9.3 — asynchronous
// translation job filling the other eager locales (and on-demand requests)
// from the entity's source localized_content rows.
registerExecutionJobHandler(LOCALIZATION_JOB_KIND, {
  resourceClass: "llm",
  timeoutSec: 900,
  async run(payload, { db, job }) {
    return runLocalizeArtifact(payload, { db, job });
  },
});
