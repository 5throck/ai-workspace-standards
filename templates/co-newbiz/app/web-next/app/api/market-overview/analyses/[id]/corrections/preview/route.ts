// 사람 보정 미리보기 (design 2026-12-12-s1-consistency §5.2·§5.5) — **쓰기 없음**.
//
// 저장 라우트와 같은 계산 함수(buildCorrection)를 부르고 결과만 돌려준다:
// 미리보기와 저장이 다른 수를 낼 수 없게 하려면 계산이 하나여야 한다(§5.5 규칙 2).
// 부작용은 정말로 없다 — 버전 행도, 감사 행도, 잡 큐 변경도 만들지 않는다.
//
// 정합 위반은 여기서 422가 아니라 200 + `consistency[]`로 돌려준다: 사람은
// 위반 목록을 보면서 입력을 고치고, 화면은 그 목록이 비지 않으면 저장 버튼을
// 비활성화한다(§5.5 규칙 3).
import { buildCorrection } from "../../../../../../../lib/sizing-correction.ts";
import { prepareCorrection } from "../../../../../../../lib/sizing-correction-request.ts";
import { resolveRequestLocale } from "../../../../../../../lib/request-locale.ts";
import { fail, ok } from "../../../../../../../lib/envelope.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const prep = await prepareCorrection(request, params);
  if (!prep.ok) return prep.response;
  const locale = await resolveRequestLocale(request, { userId: prep.base.userId }, { db: prep.base.db });

  const result = buildCorrection(prep.base.payload, prep.base.request, locale);
  if (!result.ok) return fail(400, result.code, result.message, result.details);

  return ok(result.outcome.preview, 200, {
    preview: true,
    consistent: result.outcome.violations.length === 0,
  });
}
