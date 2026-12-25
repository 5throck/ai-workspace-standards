// 가치사슬 전파 항목의 **일괄 반영** (design 2026-12-12-s1-consistency §6.6 "병렬 처리",
// §6.8 지연 조각 ①–④).
//
// 작업 단위는 **산업(분석) 하나의 재분석**이다(§6.6). 한 사람이 열린 `반영 필요` 항목 여러
// 개를 골라 한 번에 제출하면, 이 모듈은 항목을 **분석별로 묶어** 분석마다 기존 백그라운드
// 작업 큐(`execution_job`, kind `market-sizing.rerun`)에 작업 1건을 제출한다 — 항목마다
// 작업을 만들지 않는다. 새 스케줄러를 만들지 않는다: 제출·선점·완료·실패·재시도·회수는
// 이미 `lib/execution-jobs.ts`가 소유하고, 워커(`scripts/co-newbiz/job-worker.ts`)가
// 소화한다.
//
// 지키는 경계(설계 §6.3·§6.6, 바뀌면 안 되는 것):
//   - 이 모듈은 **어떤 매트릭스 버전도 쓰지 않는다.** 숫자를 쓰는 경로는 각 산업의 재분석
//     파이프라인 하나뿐이고, 그 저장은 자체 정합 게이트를 통과한 뒤 자기 트랜잭션에서
//     자기 항목을 닫는다(`completeAndChainPropagation`).
//   - 항목 전이(`open → rerun_started`)는 **제출 요청의 트랜잭션 안에서** 일어난다 — 배치
//     행·작업 행·항목 전이가 함께 커밋되거나 함께 되돌아간다.
//   - 제출된 배치 밖에서 자동 재분석은 없다(사람이 고른 항목만 간다).
//
// **상한(§6.8 ③)의 숫자와 출처** — 발명하지 않고 저장소가 이미 쓰는 값을 쓴다:
//   - 산업 수 상한 5 = 연계 산업 대기 큐의 기존 선택 상한(`LinkCandidatesModal.tsx`가
//     `>= 5`에서 문구를 띄운다, 로케일 키 `stages.s1.analysisSetup.upTo5ItemsCan`
//     "대기 큐는 최대 5건까지 선택할 수 있습니다"). 한 사람이 한 번에 띄우는 산업 분석
//     수의 기존 상한이며, 오늘은 UI에만 있었다 — 배치가 서버에서 같은 수를 강제한다.
//   - 재시도 예산 2 = `execution_jobs.ts`의 `DEFAULT_JOB_MAX_RETRY`(첫 실행 + 재시도 2 =
//     시도 3회).
//   - 산업당 LLM 호출 25 = 설계 §6.6 item 5의 측정치(JSON 호출 약 15건 + 단계 요약 약
//     10건). 코드로 확인: `market-sizing-pipeline.ts`의 `askJsonTracked` 호출 지점 15개 +
//     `summarize` 기본 10회.
//   - 비용 상한 375 호출 = 5 산업 × 3 시도 × 25 호출. 재시도 예산이 올라가면 5 산업
//     배치가 이 상한을 넘어 **거부된다**(상한이 실제로 동작한다는 뜻이다).
//   단위를 USD가 아니라 호출 수로 두는 이유: 이 저장소는 모르는 모델의 단가를 **추정하지
//   않는다**(`config/llm-pricing.yaml` 헤더 — "An unknown model has NO entry on purpose …
//   Never guess a price"; `scripts/eval/llm-suites.ts`의 `RunLedger`는 단가 없는 모델을
//   만나면 실행을 멈춘다). 제출 시점에 USD 상한을 계산하려면 단가를 지어내야 하므로,
//   상한은 큐가 실제로 통제하는 단위(시도 = 파이프라인 실행 1회)로 센다.
//
// 문구는 여기에 없다 — 화면 문구는 `locales/*.json`이 소유한다(코드 파일 한글 산문 금지 규율).
import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";
import { appendAudit } from "../../../db/lib/access-control.ts";
import { DEFAULT_JOB_MAX_RETRY, type ExecutionJobRow, submitJob } from "./execution-jobs.ts";
import type { Locale } from "../i18n/config.ts";
import { isCustomerDirection, markPropagationRerunStarted } from "./sizing-propagation.ts";

/** 사람이 한 번에 띄울 수 있는 산업 수 — 연계 산업 대기 큐의 기존 선택 상한(5). */
export const PROPAGATION_BATCH_MAX_INDUSTRIES = 5;

/** 산업 1회 재분석의 LLM 호출 수(설계 §6.6 item 5 측정치: 15 JSON + 10 단계 요약). */
export const SIZING_RUN_LLM_CALLS = 25;

/** 배치가 쓸 수 있는 최대 시도 수 = 산업 상한 × (1 + 재시도 예산). */
export const PROPAGATION_BATCH_MAX_ATTEMPTS = PROPAGATION_BATCH_MAX_INDUSTRIES * (1 + DEFAULT_JOB_MAX_RETRY);

/** 배치 하나의 비용 상한(LLM 호출 수) = 최대 시도 × 산업당 호출 수. */
export const PROPAGATION_BATCH_COST_CAP_LLM_CALLS = PROPAGATION_BATCH_MAX_ATTEMPTS * SIZING_RUN_LLM_CALLS;

/** 배치 행이 보이는 상태 — 작업 상태(`execution_job.status`)를 사람의 네 단어로 접는다. */
export type PropagationBatchRowState = "waiting" | "running" | "done" | "failed";

export type PropagationBatchErrorCode =
  | "batch_empty"
  | "batch_too_large"
  | "batch_cost_cap_exceeded"
  | "batch_item_not_found"
  | "batch_item_not_open"
  | "batch_item_not_actionable"
  | "batch_analysis_not_found";

/** 계획·제출의 거절 — 라우트가 상태 코드와 오류 코드로 옮긴다(문구는 카탈로그가 소유). */
export class PropagationBatchError extends Error {
  constructor(
    readonly code: PropagationBatchErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "PropagationBatchError";
  }
}

export interface PropagationBatchPlanRow {
  analysisId: string;
  industryId: string;
  industryName: string | null;
  /** 이 행이 처리하는 항목 — 분석 하나가 여러 항목을 받을 수 있다(원점이 다르면 정당). */
  itemIds: string[];
  /** 제출 시점의 최신 버전 번호 — 멱등 재시도 판정의 기준값(없으면 null). */
  expectedLatestVersionNo: number | null;
}

export interface PropagationBatchPlan {
  rows: PropagationBatchPlanRow[];
  itemCount: number;
  /** 최악의 LLM 호출 수 = 산업 수 × (1 + 재시도 예산) × 산업당 호출 수. */
  estimatedLlmCalls: number;
  costCapLlmCalls: number;
}

interface ItemRow {
  id: string;
  analysis_id: string;
  industry_id: string;
  industry_name: string | null;
  relation: string;
  state: string;
}

const marks = (n: number): string => Array.from({ length: n }, () => "?").join(",");

function latestVersionNo(db: Database, analysisId: string): number | null {
  const row = db
    .query("SELECT MAX(version_no) AS m FROM market_sizing_version WHERE analysis_id = ?")
    .get(analysisId) as { m: number | null } | undefined;
  return row?.m ?? null;
}

/**
 * 제출 계획 — 항목을 분석별로 묶고 상한을 판정한다. **쓰기 없음**(라우트가 미리 보기에도 쓸
 * 수 있는 순수 읽기 단계).
 *
 * 거절 규칙(모두 명시적 코드):
 *   - 빈 선택 → `batch_empty`
 *   - 열린 항목이 아님(이미 반영·무시·재분석 중) → `batch_item_not_open`(409)
 *   - 참고 방향 항목(원점이 이 산업의 공급자 — 흐르는 수치 없음) → `batch_item_not_actionable`
 *     (설계 §6.3: 재분석은 방향에 달린다. 일괄 반영도 같은 규칙을 따른다)
 *   - 산업 수 > 5 → `batch_too_large`
 *   - 최악 호출 수 > 375 → `batch_cost_cap_exceeded`
 */
export function planPropagationBatch(db: Database, itemIds: readonly string[]): PropagationBatchPlan {
  const ids = [...new Set(itemIds.map((v) => v.trim()).filter((v) => v.length > 0))];
  if (ids.length === 0) throw new PropagationBatchError("batch_empty", "Select at least one propagation notice.");

  const rows = db
    .query(
      `SELECT p.id, p.analysis_id, p.industry_id, i.name_ko AS industry_name, p.relation, p.state
         FROM market_sizing_propagation p
         JOIN md_industry i ON i.id = p.industry_id
        WHERE p.id IN (${marks(ids.length)})`,
    )
    .all(...ids) as ItemRow[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  // 없는 항목은 404로 접는다(404-not-403 — 남의 항목과 없는 항목을 구분해 알리지 않는다).
  for (const id of ids) {
    if (!byId.has(id))
      throw new PropagationBatchError("batch_item_not_found", "Unknown propagation notice.", { item_id: id });
  }
  for (const row of rows) {
    if (row.state !== "open") {
      throw new PropagationBatchError("batch_item_not_open", "This propagation notice is no longer open.", {
        item_id: row.id,
        state: row.state,
      });
    }
    if (!isCustomerDirection(row.relation)) {
      throw new PropagationBatchError(
        "batch_item_not_actionable",
        "A reference-direction notice has no re-analysis to run (no number flows from the origin).",
        { item_id: row.id, relation: row.relation },
      );
    }
  }

  const grouped = new Map<string, PropagationBatchPlanRow>();
  for (const row of rows) {
    const existing = grouped.get(row.analysis_id);
    if (existing) {
      existing.itemIds.push(row.id);
      continue;
    }
    grouped.set(row.analysis_id, {
      analysisId: row.analysis_id,
      industryId: row.industry_id,
      industryName: row.industry_name,
      itemIds: [row.id],
      expectedLatestVersionNo: latestVersionNo(db, row.analysis_id),
    });
  }
  const planRows = [...grouped.values()].sort((a, b) => a.analysisId.localeCompare(b.analysisId));
  if (planRows.length > PROPAGATION_BATCH_MAX_INDUSTRIES) {
    throw new PropagationBatchError(
      "batch_too_large",
      `A batch may hold at most ${PROPAGATION_BATCH_MAX_INDUSTRIES} industries.`,
      { max: PROPAGATION_BATCH_MAX_INDUSTRIES, industries: planRows.length },
    );
  }
  const estimatedLlmCalls = planRows.length * (1 + DEFAULT_JOB_MAX_RETRY) * SIZING_RUN_LLM_CALLS;
  if (estimatedLlmCalls > PROPAGATION_BATCH_COST_CAP_LLM_CALLS) {
    throw new PropagationBatchError(
      "batch_cost_cap_exceeded",
      `This batch could spend ${estimatedLlmCalls} LLM calls, above the ceiling of ${PROPAGATION_BATCH_COST_CAP_LLM_CALLS}.`,
      { estimated_llm_calls: estimatedLlmCalls, cap: PROPAGATION_BATCH_COST_CAP_LLM_CALLS },
    );
  }
  return {
    rows: planRows,
    itemCount: ids.length,
    estimatedLlmCalls,
    costCapLlmCalls: PROPAGATION_BATCH_COST_CAP_LLM_CALLS,
  };
}

/** 같은 분석의 작업이 이미 대기·실행 중인가 — 있으면 새로 만들지 않고 그 작업에 항목을 덧붙인다. */
function activeJobForAnalysis(db: Database, analysisId: string): ExecutionJobRow | null {
  return db
    .query(
      `SELECT * FROM execution_job
        WHERE kind = 'market-sizing.rerun' AND status IN ('queued', 'running')
          AND json_extract(payload_json, '$.analysisId') = ?
        ORDER BY created_at ASC, id ASC LIMIT 1`,
    )
    .get(analysisId) as ExecutionJobRow | null;
}

interface JobPayload {
  analysisId: string;
  propagationItemIds?: string[];
  expectedLatestVersionNo?: number | null;
  batchId?: string;
  outputLocale?: string;
}

/**
 * 제출 — 배치 행·행별 작업·항목 전이를 **한 트랜잭션**에서 쓴다.
 *
 * 같은 분석의 대기·실행 중 작업이 있으면 새 작업을 만들지 않고 그 작업 페이로드에 항목 id를
 * 덧붙인다(§6.6 3 — `execution_job`에는 중복 방지 유니크 제약이 없다). 그 실행이 저장될 때
 * `completeAndChainPropagation`이 이 분석의 `rerun_started` 항목을 모두 닫으므로, 덧붙인
 * 항목도 같은 저장으로 정리된다.
 */
export function submitPropagationBatch(
  db: Database,
  input: {
    itemIds: readonly string[];
    actor: string;
    now: string;
    batchId?: string;
    /** Submitter's resolved output locale captured at enqueue time (ADR-0230 §4.2). */
    outputLocale?: Locale;
  },
): { batchId: string; rows: Array<{ analysisId: string; industryId: string; jobId: string; reusedJob: boolean }> } {
  return db.transaction(() => {
    const plan = planPropagationBatch(db, input.itemIds);
    const batchId = input.batchId ?? ulid();
    db.run(
      `INSERT INTO market_sizing_propagation_batch
         (id, created_by, created_at, industry_count, item_count, estimated_llm_calls, cost_cap_llm_calls)
       VALUES (?,?,?,?,?,?,?)`,
      [batchId, input.actor, input.now, plan.rows.length, plan.itemCount, plan.estimatedLlmCalls, plan.costCapLlmCalls],
    );
    const out: Array<{ analysisId: string; industryId: string; jobId: string; reusedJob: boolean }> = [];
    for (const row of plan.rows) {
      const active = activeJobForAnalysis(db, row.analysisId);
      let jobId: string;
      let reusedJob = false;
      if (active) {
        const payload = JSON.parse(active.payload_json) as JobPayload;
        const merged = [...new Set([...(payload.propagationItemIds ?? []), ...row.itemIds])];
        db.run("UPDATE execution_job SET payload_json = ?, updated_at = ? WHERE id = ?", [
          JSON.stringify({
            ...payload,
            analysisId: row.analysisId,
            propagationItemIds: merged,
            expectedLatestVersionNo: payload.expectedLatestVersionNo ?? row.expectedLatestVersionNo,
            batchId: payload.batchId ?? batchId,
            ...(payload.outputLocale ? {} : input.outputLocale ? { outputLocale: input.outputLocale } : {}),
          }),
          input.now,
          active.id,
        ]);
        jobId = active.id;
        reusedJob = true;
      } else {
        const job = submitJob(db, {
          kind: "market-sizing.rerun",
          payload: {
            analysisId: row.analysisId,
            propagationItemIds: row.itemIds,
            expectedLatestVersionNo: row.expectedLatestVersionNo,
            batchId,
          } satisfies JobPayload,
          resourceClass: "llm",
          createdBy: input.actor,
          timeoutSec: 1800,
          ...(input.outputLocale ? { outputLocale: input.outputLocale } : {}),
        });
        jobId = job.id;
      }
      db.run(
        `INSERT INTO market_sizing_propagation_batch_item
           (id, batch_id, analysis_id, industry_id, job_id, item_ids_json, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        [ulid(), batchId, row.analysisId, row.industryId, jobId, JSON.stringify(row.itemIds), input.now],
      );
      // 항목 전이 — 같은 트랜잭션. 경쟁(다른 요청이 먼저 닫음)이면 전체를 되돌린다:
      // "배치는 제출됐는데 항목은 다른 상태"를 남기지 않는다.
      for (const itemId of row.itemIds) {
        if (!markPropagationRerunStarted(db, itemId, row.analysisId)) {
          throw new PropagationBatchError("batch_item_not_open", "This propagation notice is no longer open.", {
            item_id: itemId,
          });
        }
        appendAudit(db, {
          actor: input.actor,
          action: "market_sizing_propagation.rerun_started",
          target: itemId,
          now: input.now,
        });
      }
      out.push({ analysisId: row.analysisId, industryId: row.industryId, jobId, reusedJob });
    }
    appendAudit(db, {
      actor: input.actor,
      action: "market_sizing_propagation.batch_submitted",
      target: batchId,
      now: input.now,
    });
    return { batchId, rows: out };
  })();
}

/** `execution_job.status` → 사람이 보는 네 상태. 취소는 실패로 접는다(사람이 할 일이 같다). */
export function batchStateOf(jobStatus: string | null): PropagationBatchRowState {
  switch (jobStatus) {
    case "running":
      return "running";
    case "succeeded":
      return "done";
    case "failed":
    case "cancelled":
      return "failed";
    default:
      return "waiting";
  }
}

export interface PropagationBatchRowView {
  analysis_id: string;
  industry_id: string;
  industry_name: string | null;
  job_id: string;
  job_status: string | null;
  state: PropagationBatchRowState;
  attempt: number;
  /** 이 행이 처리 중인 항목들 — 상태·관계·원점·실패 사유를 함께 내려 화면이 행마다 보여준다. */
  items: PropagationBatchNoticeView[];
  /** 작업 실패 사유 → 항목 사유 순. 둘 다 없으면 null(지어내지 않는다). */
  last_error: string | null;
}

/** 배치 행이 처리하는 알림 하나의 표시용 값 — 어느 산업의 변경이 어떤 관계로 왔는지. */
export interface PropagationBatchNoticeView {
  id: string;
  state: string;
  relation: string;
  depth: number;
  origin_industry_id: string;
  origin_industry_name: string | null;
  last_error: string | null;
}

export interface PropagationBatchView {
  id: string;
  created_by: string;
  created_at: string;
  industry_count: number;
  item_count: number;
  estimated_llm_calls: number;
  cost_cap_llm_calls: number;
  states: Record<PropagationBatchRowState, number>;
  rows: PropagationBatchRowView[];
}

interface BatchRow {
  id: string;
  created_by: string;
  created_at: string;
  industry_count: number;
  item_count: number;
  estimated_llm_calls: number;
  cost_cap_llm_calls: number;
}

interface BatchItemRow {
  analysis_id: string;
  industry_id: string;
  industry_name: string | null;
  job_id: string;
  item_ids_json: string;
  job_status: string | null;
  attempt: number | null;
  job_error: string | null;
}

/**
 * 배치 하나의 상태 — 읽기 전용. 작업 상태는 `execution_job`에서, 항목 사유는
 * `market_sizing_propagation.last_error`에서 읽는다(사본을 저장하지 않는다).
 */
export function readPropagationBatch(db: Database, batchId: string): PropagationBatchView | null {
  const batch = db.query("SELECT * FROM market_sizing_propagation_batch WHERE id = ?").get(batchId) as BatchRow | null;
  if (!batch) return null;
  const rows = db
    .query(
      `SELECT bi.analysis_id, bi.industry_id, i.name_ko AS industry_name, bi.job_id, bi.item_ids_json,
              j.status AS job_status, j.attempt AS attempt, j.error AS job_error
         FROM market_sizing_propagation_batch_item bi
         JOIN md_industry i ON i.id = bi.industry_id
         LEFT JOIN execution_job j ON j.id = bi.job_id
        WHERE bi.batch_id = ?
        ORDER BY i.name_ko, bi.analysis_id`,
    )
    .all(batchId) as BatchItemRow[];

  const allItemIds = rows.flatMap((r) => {
    try {
      const parsed = JSON.parse(r.item_ids_json) as unknown;
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  });
  const itemState = new Map<string, PropagationBatchNoticeView>();
  if (allItemIds.length > 0) {
    const found = db
      .query(
        `SELECT p.id, p.state, p.relation, p.depth, p.root_industry_id, ri.name_ko AS origin_industry_name, p.last_error
           FROM market_sizing_propagation p
           JOIN md_industry ri ON ri.id = p.root_industry_id
          WHERE p.id IN (${marks(allItemIds.length)})`,
      )
      .all(...allItemIds) as Array<{
      id: string;
      state: string;
      relation: string;
      depth: number;
      root_industry_id: string;
      origin_industry_name: string | null;
      last_error: string | null;
    }>;
    for (const row of found) {
      itemState.set(row.id, {
        id: row.id,
        state: row.state,
        relation: row.relation,
        depth: row.depth,
        origin_industry_id: row.root_industry_id,
        origin_industry_name: row.origin_industry_name,
        last_error: row.last_error,
      });
    }
  }

  const states: Record<PropagationBatchRowState, number> = { waiting: 0, running: 0, done: 0, failed: 0 };
  const viewRows: PropagationBatchRowView[] = rows.map((row) => {
    let ids: string[] = [];
    try {
      const parsed = JSON.parse(row.item_ids_json) as unknown;
      ids = Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      ids = [];
    }
    // 지워졌거나 읽을 수 없는 항목(드묾)은 지어내지 않는다 — id만 남기고 나머지는 null.
    const items: PropagationBatchNoticeView[] = ids.map(
      (id) =>
        itemState.get(id) ?? {
          id,
          state: "unknown",
          relation: "",
          depth: 0,
          origin_industry_id: "",
          origin_industry_name: null,
          last_error: null,
        },
    );
    const state = batchStateOf(row.job_status);
    states[state] += 1;
    const itemError = items.map((i) => i.last_error).find((v): v is string => typeof v === "string" && v.length > 0);
    return {
      analysis_id: row.analysis_id,
      industry_id: row.industry_id,
      industry_name: row.industry_name,
      job_id: row.job_id,
      job_status: row.job_status,
      state,
      attempt: row.attempt ?? 0,
      items,
      last_error: row.job_error ?? itemError ?? null,
    };
  });
  return { ...batch, states, rows: viewRows };
}

/**
 * 이 분석이 마지막으로 참여한 배치 — 리포트 패널이 그린다(없으면 null). 배치가 여러 산업을
 * 묶으므로 행은 **배치 전체**의 행을 돌려준다: 패널이 "산업별 진행"을 그대로 보여준다.
 */
export function latestPropagationBatchForAnalysis(db: Database, analysisId: string): PropagationBatchView | null {
  const row = db
    .query(
      `SELECT batch_id FROM market_sizing_propagation_batch_item
        WHERE analysis_id = ?
        ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(analysisId) as { batch_id: string } | null;
  return row ? readPropagationBatch(db, row.batch_id) : null;
}

/** 계획만 필요한 호출자(라우트의 사전 검사)용 얇은 래퍼 — 예외를 그대로 던진다. */
export function propagationBatchCaps(): { maxIndustries: number; maxLlmCalls: number; maxAttempts: number } {
  return {
    maxIndustries: PROPAGATION_BATCH_MAX_INDUSTRIES,
    maxLlmCalls: PROPAGATION_BATCH_COST_CAP_LLM_CALLS,
    maxAttempts: PROPAGATION_BATCH_MAX_ATTEMPTS,
  };
}
