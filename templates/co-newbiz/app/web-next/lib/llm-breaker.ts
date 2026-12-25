// LLM 제공사 차단기(circuit breaker) — design 2026-12-12-s1-consistency §6.6 item 5
// (지연 조각 ④: LLM 429 처리·차단기).
//
// 왜 필요한가. `lib/llm.ts`의 전송 계층은 429를 **처리하지 않았다** — 재시도 1회는
// 빈 응답(EmptyResponseError)에만 붙어 있고, 429는 그대로 실패 사유가 되어 실행이
// 멈춘다(결정 2). 일괄 반영은 그 실패를 산업 수만큼 반복하므로, 제공사가 우리를
// 거절하는 동안 남은 작업이 **각자 429를 한 번씩 맞고** 큐를 소진한다. 그 반복이
// 제공사 쪽에서는 "계속 두드린다"로 보인다.
//
// 이 모듈은 **병렬 실행 계층의 작업 큐와 같은 저장소**(DB)를 쓰는 차단기다. 프로세스
// 메모리에 두면 워커 1개만 멈추고 나머지 워커(동시 3개)는 계속 두드린다 — 그래서
// 기존 `web-research.ts`의 제공사 차단기(프로세스 메모리, 10분)와 달리 DB를 읽는다.
//
// **새 테이블을 만들지 않는다.** 429 관측은 이미 런 장부(`llm_call_log`)에 남는다 —
// `completeOrFallback`이 제공사 실패를 `ok=0, error='LLM HTTP 429: …'`로 기록한다
// (`lib/llm.ts`). 그래서 차단기의 상태 = "최근 창 안의 429 실패 건수"이고, 별도
// 카운터·리셋 작업이 필요 없다(장부가 곧 근거다).
//
// 임계값과 리셋 조건:
//   - 임계값 3 = `DEFAULT_CLASS_CONCURRENCY.llm`(`lib/execution-jobs.ts`) — 동시 실행
//     상한과 같은 수다. LLM 작업 한 웨이브(3건)가 모두 429를 맞으면 일시적 튐이 아니라
//     제공사가 우리를 거절하는 상태로 본다.
//   - 창/리셋 10분 = `web-research.ts`의 `CIRCUIT_MS`와 같은 값(그 차단기의 관행을
//     그대로 쓴다 — 새 숫자를 발명하지 않는다). 창의 **가장 최근 429로부터** 10분이
//     지나면 그 실패는 창 밖으로 나가고, 차단기는 자동으로 닫힌다(별도 리셋 호출 없음).
import type { Database } from "bun:sqlite";

/** 제공사 실패 사유의 접두사 — `runProvider`가 429에서 던지는 문구의 시작. */
export const LLM_RATE_LIMIT_MARKER = "LLM HTTP 429";

/** 한 웨이브(동시 실행 상한)가 전부 429면 차단기를 연다(DEFAULT_CLASS_CONCURRENCY.llm). */
export const LLM_BREAKER_THRESHOLD = 3;

/** 차단기 창 — `web-research.ts` `CIRCUIT_MS`와 같은 10분. */
export const LLM_BREAKER_WINDOW_MS = 10 * 60 * 1000;

export interface LlmBreakerState {
  /** true면 지금은 제공사를 두드리지 않는다. */
  open: boolean;
  /** 창 안의 429 실패 건수. */
  rate_limit_failures: number;
  /** 차단기가 닫힐 때까지 남은 초(닫혀 있으면 0). */
  retry_after_sec: number;
  /** 창 안 마지막 429의 시각(없으면 null). */
  last_failure_at: string | null;
  threshold: number;
  window_sec: number;
}

/** 실패 사유(파이프라인 `last_error`·러너 로그)가 429를 가리키는가. */
export function isLlmRateLimitReason(reason: string | null | undefined): boolean {
  return typeof reason === "string" && reason.includes(LLM_RATE_LIMIT_MARKER);
}

/**
 * 현재 차단기 상태 — `llm_call_log`의 최근 429 실패만 본다(읽기 전용, 쓰기 없음).
 * `now`는 테스트 시임이다(실제 시각을 쓰면 창 경계 테스트가 시계에 의존한다).
 */
export function llmBreakerState(db: Database, now: Date = new Date()): LlmBreakerState {
  const windowStart = new Date(now.getTime() - LLM_BREAKER_WINDOW_MS).toISOString();
  const row = db
    .query(
      `SELECT COUNT(*) AS n, MAX(created_at) AS last
         FROM llm_call_log
        WHERE ok = 0 AND error LIKE ? AND created_at >= ?`,
    )
    .get(`${LLM_RATE_LIMIT_MARKER}%`, windowStart) as { n: number; last: string | null } | undefined;
  const failures = row?.n ?? 0;
  const open = failures >= LLM_BREAKER_THRESHOLD;
  const last = row?.last ?? null;
  const retryAfterSec =
    open && last
      ? Math.max(0, Math.ceil((new Date(last).getTime() + LLM_BREAKER_WINDOW_MS - now.getTime()) / 1000))
      : 0;
  return {
    open,
    rate_limit_failures: failures,
    retry_after_sec: retryAfterSec,
    last_failure_at: last,
    threshold: LLM_BREAKER_THRESHOLD,
    window_sec: Math.round(LLM_BREAKER_WINDOW_MS / 1000),
  };
}
