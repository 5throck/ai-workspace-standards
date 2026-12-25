// 일괄 반영 작업 상태 (design 2026-12-12-s1-consistency §6.6 item 9 — "작업 단위 진행률은
// `execution_job.status`에서 읽는다").
//
// 읽기 전용. 행은 산업(분석) 하나이고, 상태는 작업 큐의 상태를 사람의 네 단어
// (`대기/진행/완료/실패`)로 접은 값이며, 실패 사유는 작업 행의 `error` → 항목의
// `last_error` 순으로 읽는다. 이 라우트는 아무것도 쓰지 않는다 — 배치를 만들거나 다시
// 띄우는 일은 POST(`/api/market-overview/propagation-batches`)의 몫이다.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { readPropagationBatch } from "../../../../../lib/sizing-propagation-batch.ts";

export async function GET(request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { batchId } = await params;
  const db = getDb();
  const batch = readPropagationBatch(db, batchId);
  if (!batch) return notFound();
  return ok(batch, 200, { industries: batch.rows.length });
}
