// POST /api/market-overview/analyses/[id]/segment-remap — **적용**.
//
// 사람이 적은 옛→새 세그먼트 사상을 저장된 참조에 적용한다(design
// 2026-12-12-s1-consistency §6.4 "세그먼트 변경의 종류별 대응", §6.8 지연 ⑥).
// 사상은 오직 본문으로만 들어온다 — 서버는 옛 코드가 어느 새 코드가 되는지
// **판단하지 않는다**(§6.4: 자동 사상은 하지 않는다). 적용 대상은 `to` 버전에
// **이미 고정된** 기회들이고, 옮겨지는 것은 저장된 참조 두 곳뿐이다:
// `target_scope_segment.code`, `entry_market_step.segment_tags_json`.
//
// 다시 쓰지 않는 것: 매트릭스와 그 셀 키(그 버전의 것이다 — 축은 재분석·`seed`로만
// 바뀐다), 고정(`sizing_version_id`), ADR-0181의 동결 JSON 열(그 열에서만 읽히는
// 낡은 참조가 있으면 422로 막고 사람이 그 화면에서 한 번 저장하게 한다).
//
// 안전장치: 적용 **전에** 결과가 새 축 안에 있는지 확인한다(PR 1149 게이트와 같은
// 술어). 하나라도 축 밖이면 422로 거부하고 아무것도 쓰지 않는다. 쓰기는 트랜잭션
// 하나이고, 그 안에 참조 쓰기·재매핑 기록·기회별 감사 행이 함께 있다 — 반쪽 쓰기는
// 일어나지 않는다(ADR-0012, FR-SEC-07).
//
// HUMAN-ONLY (boundary #2): 사상은 사람의 진술이므로 에이전트 주체는 403 human_only.
// Audit: opportunity_segment_reference.remap (기회마다),
//        market_sizing_analysis.segment_remap (분석 한 건).
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { prepareSegmentRemap, segmentRemapBody } from "../../../../../../lib/segment-remap-request.ts";
import { applySegmentRemap } from "../../../../../../../../db/repositories/segment-axis-remap.repository.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const prep = await prepareSegmentRemap(request, params);
  if (!prep.ok) return prep.response;
  const base = prep.base;
  const { plan } = base;

  // 매핑 없는 옛 코드를 조용히 버리지 않는다 (§6.4). 정책(`unmapped_policy:
  // "drop"`)이 없으면 미해결 목록을 돌려주고 아무것도 쓰지 않는다.
  if (plan.unmapped.length > 0) {
    return fail(
      400,
      "invalid_request",
      `${plan.unmapped_codes.length} old segment code(s) on the stored references have no mapping: ${plan.unmapped_codes.join(", ")}. Map them, or send unmapped_policy "drop" to accept them as dropped.`,
      {
        reason: "unmapped_segment_codes",
        unmapped_codes: plan.unmapped_codes,
        unmapped: plan.unmapped,
        remedy:
          'Map each old code, or send unmapped_policy: "drop" if you accept them as dropped — they are never dropped silently.',
      },
    );
  }
  if (plan.legacy.length > 0) {
    return fail(
      400,
      "invalid_request",
      "A stale reference lives only in a frozen JSON column (ADR-0181), which this tool never rewrites. Save that opportunity's target scope / entry-market chain once so the reference moves into the FK tables, then remap.",
      { reason: "legacy_reference_not_rewritable", legacy: plan.legacy },
    );
  }
  if (plan.violations.length > 0) {
    return fail(
      400,
      "invalid_request",
      "The remapped references would still carry codes outside the target version's axis, so nothing was saved.",
      { reason: "result_off_axis", violations: plan.violations, to_axis: base.toAxis.map((s) => s.code) },
    );
  }
  if (plan.rows.length === 0) {
    return fail(
      400,
      "invalid_request",
      "No stored reference under the target version carries a code the mapping would move.",
      {
        reason: "nothing_to_remap",
        from_version_no: base.fromVersion.version_no,
        to_version_no: base.toVersion.version_no,
      },
    );
  }

  const now = base.at;
  const applied = base.db.transaction(() => {
    const result = applySegmentRemap(base.db, {
      analysis_id: base.analysisId,
      from_version: base.fromVersion,
      to_version: base.toVersion,
      plan,
      mapping: base.mapping,
      unmapped_codes: plan.unmapped_codes,
      unmapped_policy: base.unmappedPolicy,
      targets: base.targets,
      actor: base.userId,
      now,
    });
    // 감사는 기회마다 한 행 — "누가 이 기회의 참조를 옮겼나"를 그 기회에서 바로
    // 읽을 수 있어야 한다. 재매핑 id가 대상에 실려 기록 행과 이어진다.
    for (const opportunityId of result.written_opportunity_ids) {
      appendAudit(base.db, {
        actor: base.userId,
        action: "opportunity_segment_reference.remap",
        target: `${opportunityId}#segment-axis-remap:${result.remap_id}@${base.via === "cookie" ? "ui" : "api"}`,
        now,
      });
    }
    appendAudit(base.db, {
      actor: base.userId,
      action: "market_sizing_analysis.segment_remap",
      target: `${base.analysisId}:v${base.fromVersion.version_no}->v${base.toVersion.version_no}#${result.remap_id}`,
      now,
    });
    return result;
  })();

  return ok({
    ...segmentRemapBody(base),
    remap_id: applied.remap_id,
    applied: {
      affected_opportunities: applied.written_opportunity_ids.length,
      rows: plan.rows.length,
      opportunity_ids: applied.written_opportunity_ids,
    },
  });
}
