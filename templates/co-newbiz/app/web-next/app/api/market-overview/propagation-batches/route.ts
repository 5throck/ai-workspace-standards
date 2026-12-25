// 일괄 반영 제출 (design 2026-12-12-s1-consistency §6.6 "병렬 처리", §6.8 지연 조각 ①–④).
//
// 한 사람이 열린 `반영 필요` 전파 항목 여러 개를 골라 한 번에 제출한다. 작업 단위는
// **산업(분석) 하나의 재분석**이므로, 서버는 항목을 분석별로 묶어 분석마다 기존
// 백그라운드 작업 큐(`execution_job`, kind `market-sizing.rerun`)에 작업 1건을 제출하고
// 배치 id와 작업 id 목록을 돌려준다. 요청은 여기서 끝난다(파이프라인은 워커가 돈다).
//
// 경계(바뀌면 안 되는 것):
//   - 이 라우트는 어떤 매트릭스도 쓰지 않는다. 각 산업의 저장은 그 산업의 재분석이
//     자기 정합 게이트를 통과한 뒤 자기 트랜잭션에서 한다.
//   - 항목 전이(`open → rerun_started`)는 배치 행·작업 행과 **같은 트랜잭션**이다.
//   - 제출된 배치 밖에서 자동 재분석은 없다.
//
// 상한(§6.8 ③)은 `lib/sizing-propagation-batch.ts`가 소유한다 — 산업 수 5(연계 산업 대기
// 큐의 기존 선택 상한)와 비용 상한 375 LLM 호출(5 산업 × 3 시도 × 산업당 25 호출).
// 거부는 명시적 코드(`batch_too_large`·`batch_cost_cap_exceeded`)로 돌려준다.
//
// 429 처리(§6.6 item 5): 제공사 차단기가 열려 있으면(`lib/llm-breaker.ts` — 최근 10분
// 429 실패 3건) 작업을 만들지 않고 429 `llm_rate_limited`로 거절한다. 배치를 만들고
// 나서 전부 429로 죽는 것보다, 아무것도 만들지 않는 편이 사람에게 정직하다.
import { getDb } from "../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../lib/envelope.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { llmBreakerState } from "../../../../lib/llm-breaker.ts";
import {
  PropagationBatchError,
  propagationBatchCaps,
  submitPropagationBatch,
} from "../../../../lib/sizing-propagation-batch.ts";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Submitting a batch reflection requires the analyst role or higher.",
  });
  if (denied) return denied;
  const outputLocale = await resolveRequestLocale(request, ctx);

  const body = (await request.json().catch(() => null)) as { item_ids?: unknown } | null;
  const raw = body?.item_ids;
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== "string")) {
    return badRequest("item_ids_required", "item_ids must be an array of propagation notice ids.");
  }
  const itemIds = raw as string[];

  const db = getDb();
  const breaker = llmBreakerState(db);
  if (breaker.open) {
    return fail(
      429,
      "llm_rate_limited",
      `The model provider is rate limiting us (${breaker.rate_limit_failures} failures in the last ${breaker.window_sec}s). Retry in ${breaker.retry_after_sec}s.`,
      { retry_after_sec: breaker.retry_after_sec, rate_limit_failures: breaker.rate_limit_failures },
    );
  }

  // Target analyses without a declared market geography (legacy NULL) cannot be
  // batch-reflected — the analyst must confirm the geography through that
  // analysis's re-run popup first (D-17).
  if (itemIds.length > 0) {
    const marks = itemIds.map(() => "?").join(",");
    const legacy = db
      .query(
        `SELECT DISTINCT a.id AS id
           FROM market_sizing_propagation p
           JOIN market_sizing_analysis a ON a.id = p.analysis_id
          WHERE p.id IN (${marks}) AND a.market_geography IS NULL
          ORDER BY a.id`,
      )
      .all(...itemIds) as Array<{ id: string }>;
    if (legacy.length > 0) {
      return fail(
        409,
        "geography_confirmation_required",
        "Legacy analyses without a market geography cannot be batch-reflected. Confirm the market geography first from that analysis's apply action.",
        { analysis_ids: legacy.map((r) => r.id) },
      );
    }
  }

  try {
    const submitted = submitPropagationBatch(db, {
      itemIds,
      actor: ctx.userId,
      now: new Date().toISOString(),
      outputLocale,
    });
    return ok(
      {
        batch_id: submitted.batchId,
        jobs: submitted.rows.map((r) => ({
          analysis_id: r.analysisId,
          industry_id: r.industryId,
          job_id: r.jobId,
          reused_job: r.reusedJob,
        })),
      },
      201,
      { ...propagationBatchCaps(), jobs: submitted.rows.length },
    );
  } catch (err) {
    if (err instanceof PropagationBatchError) {
      switch (err.code) {
        case "batch_item_not_found":
        case "batch_analysis_not_found":
          return notFound();
        case "batch_item_not_open":
          return fail(409, err.code, err.message, err.details);
        default:
          return fail(400, err.code, err.message, err.details);
      }
    }
    throw err;
  }
}
