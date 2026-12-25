// POST /api/market-overview/analyses/[id]/segment-remap/preview — **쓰기 없음**
// (design 2026-12-12-s1-consistency §6.4, §6.8 지연 ⑥).
//
// 적용 라우트와 **같은** 준비(`prepareSegmentRemap`)와 **같은** 순수 계획기를 쓴다
// — 미리보기와 적용이 다른 행을 보여 줄 수 없게 하려면 계산이 하나여야 한다
// (`corrections/preview`와 같은 규칙, §5.5 규칙 2). 부작용은 정말로 없다: 버전도,
// 참조도, 재매핑 기록도, 감사 행도 만들지 않는다.
//
// 미해결(매핑 없는) 옛 코드와 동결 JSON 열에 남은 참조는 여기서 4xx가 아니라
// 200 + 목록으로 돌려준다 — 사람은 그 목록을 보면서 사상을 고치거나 버리기를
// 선택하고, 화면은 `can_apply`가 false인 동안 적용 버튼을 비활성화한다.
import { ok } from "../../../../../../../lib/envelope.ts";
import { prepareSegmentRemap, segmentRemapBody } from "../../../../../../../lib/segment-remap-request.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const prep = await prepareSegmentRemap(request, params);
  if (!prep.ok) return prep.response;
  return ok(segmentRemapBody(prep.base), 200, { preview: true });
}
