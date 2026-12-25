// 가치사슬 전파 항목의 무시 (design 2026-12-12-s1-consistency-design §6.3,
// 결정 5 조각 1 ③ — "사유 있는 무시").
//
// 원칙: 갱신은 사람이 시작하고, 무시도 사람이 사유와 함께 남긴다. 자동으로 항목을
// 닫는 경로는 없다. 항목은 `open`/`rerun_started`에서만 닫을 수 있고(=이미 닫힌 항목은
// 409), 사유가 비어 있으면 400이다 — 사유 없는 무시는 "왜 이 알림이 무시됐는가"를
// 영영 잃는다는 뜻이다.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../../lib/envelope.ts";
import { dismissPropagationItem } from "../../../../../lib/sizing-propagation.ts";

export async function PATCH(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Dismissing a propagation notice requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { itemId } = await params;
  const db = getDb();

  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!reason) {
    return badRequest("reason_required", "A dismissal reason is required — say why this notice does not apply.");
  }

  const item = db.query("SELECT id, state FROM market_sizing_propagation WHERE id = ?").get(itemId) as {
    id: string;
    state: string;
  } | null;
  if (!item) return notFound();
  if (item.state === "done" || item.state === "dismissed") {
    return fail(409, "propagation_item_closed", `This propagation item is already ${item.state}.`, {
      state: item.state,
    });
  }

  const now = new Date().toISOString();
  const dismissed = db.transaction((): boolean => {
    if (!dismissPropagationItem(db, { itemId, reason, by: ctx.userId, now })) return false;
    appendAudit(db, { actor: ctx.userId, action: "market_sizing_propagation.dismiss", target: itemId, now });
    return true;
  })();

  if (!dismissed) {
    // 경쟁 상태 — 다른 요청이 먼저 닫았다. 같은 409 계약으로 접는다.
    const latest = db.query("SELECT state FROM market_sizing_propagation WHERE id = ?").get(itemId) as {
      state: string;
    } | null;
    return fail(409, "propagation_item_closed", "This propagation item was closed by another request.", {
      state: latest?.state ?? null,
    });
  }

  return ok({ id: itemId, state: "dismissed", dismissed_reason: reason }, 200);
}
