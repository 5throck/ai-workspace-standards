// 사람 보정의 단일 쓰기 경로 (design 2026-12-12-s1-consistency §5.2, 결정 4).
//
// 사람은 입력(앵커·가중치·믹스·CAGR)만 바꾼다. 이 라우트는 서버가 모든 셀과
// 파생 수치를 다시 계산하고(lib/sizing-correction.ts → lib/market-sizing-derivation.ts,
// 파이프라인과 같은 순수 함수), 저장 전 정합 점검(결정 3)을 통과한 경우에만
// **새 버전(N+1)** 으로 저장한다. 기존 버전은 절대 변이하지 않는다(ADR-0005).
//
// 위반이 있으면 422 + 위반 목록(§4.4.1 모양 — seed 라우트와 같은 계약)으로
// 거부하고 아무것도 쓰지 않는다. 버전이 만들어지지 않으므로 다시 제출하면 같은
// version_no를 받는다.
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { deriveDataConfidence } from "../../../../../../../../db/lib/data-confidence.ts";
import { ulid } from "../../../../../../../../db/lib/ulid.ts";
import { consistencyTolerances, segmentsOf } from "../../../../../../lib/market-sizing.ts";
import { refreshAutoSizingLinks } from "../../../../../../lib/sizing-auto-link.ts";
import { buildCorrection } from "../../../../../../lib/sizing-correction.ts";
import { prepareCorrection } from "../../../../../../lib/sizing-correction-request.ts";
import { buildPropagationSummary, createPropagationItems } from "../../../../../../lib/sizing-propagation.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { recordRunFailureSafe } from "../../../../../../lib/market-failure.ts";
import { encodeProseRef, prose } from "../../../../../../lib/localization/prose.ts";
import { insertLocalizedSourceRows } from "../../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../../lib/localization/enqueue.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";

function failureCodeOf(violations: Array<{ code: string }>): string {
  for (const code of [
    "SOURCE_COHERENCE",
    "COUNTRY_RECONCILIATION",
    "SECTION_SCOPE",
    "PIN_ANCHOR_MISMATCH",
    "SCOPE_COHERENCE",
  ]) {
    if (violations.some((v) => v.code === code)) return code;
  }
  return "matrix_inconsistent";
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const prep = await prepareCorrection(request, params);
  if (!prep.ok) return prep.response;
  const { db, analysisId, baseVersionNo, newVersionNo, payload, request: spec } = prep.base;
  const locale = await resolveRequestLocale(request, { userId: spec.by }, { db });

  const result = buildCorrection(payload, spec, locale);
  if (!result.ok) {
    return fail(400, result.code, result.message, result.details);
  }
  const { outcome } = result;

  // 결정 3 — 저장 전 정합 점검. 위반이 있으면 아무것도 쓰지 않는다(§4.4.1 모양).
  if (outcome.violations.length > 0) {
    const matrix = outcome.matrix;
    const cellTotal = Object.values(matrix.baseline2026 ?? {})
      .flatMap((row) => Object.values(row ?? {}))
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      .reduce((a, b) => a + b, 0);
    const tol = consistencyTolerances(matrix.regions.length, segmentsOf(matrix).length);
    const industryRow = db.query("SELECT industry_id FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      industry_id: string;
    } | null;
    if (industryRow) {
      recordRunFailureSafe(db, {
        industryId: industryRow.industry_id,
        analysisId,
        code: failureCodeOf(outcome.violations),
        route: "corrections",
        detail: {
          route: "corrections",
          requester: spec.by,
          base_version_no: baseVersionNo,
          violations: outcome.violations,
          warnings: outcome.warnings,
          sections: outcome.sections,
        },
        baseVersionNo,
        now: spec.at,
      });
    }
    return fail(
      422,
      "matrix_inconsistent",
      "The corrected matrix is not consistent, so nothing was saved. Check the violations below.",
      {
        violations: outcome.violations,
        warnings: outcome.warnings,
        sections: outcome.sections,
        anchor_total: matrix.anchor.total,
        cell_total: Math.round(cellTotal * 1e6) / 1e6,
        tolerances: { weight_sum: tol.weightSum, mix_sum: tol.mixSum, cell_sum: tol.cellSum },
        remedy: "입력(앵커·가중치·믹스·CAGR)을 조정해 다시 제출하세요 — 서버는 셀을 대신 고치지 않습니다.",
        base_version_no: baseVersionNo,
      },
    );
  }

  const now = spec.at;
  const versionId = ulid();
  const analysis = db
    .query("SELECT industry_id, output_locale FROM market_sizing_analysis WHERE id = ?")
    .get(analysisId) as {
    industry_id: string;
    output_locale?: string | null;
  } | null;
  // 데이터 신뢰도 등급은 새 버전 행이 함께 진다(파이프라인·seed와 같은 규칙) —
  // 보정은 셀·CAGR을 다시 계산했을 뿐 산출 기원(provenance·합성 여부)을 바꾸지 않는다.
  const confidence = deriveDataConfidence(db, analysis?.industry_id ?? "", outcome.matrix.provenance, {
    synthesized: outcome.matrix.synthesized,
  });
  // 버전 행과 감사 행은 **한 트랜잭션**이다: 감사가 실패하면 버전도 남지 않는다.
  // 감사 행 없는 버전은 추적 불가능한 쓰기이고, 그 반대(감사만 남고 버전 없음)는
  // 일어날 수 없다 — 감사는 넣은 뒤에만 쓴다(ADR-0012/FR-SEC-07).
  //
  // 동시성: `base_version_no` 확인과 INSERT 사이는 비원자적이다(둘 다 최신 버전을
  // 읽고 각자 N+1을 넣으려 할 수 있다). UNIQUE(analysis_id, version_no)를 충돌
  // 흡수기로 쓴다 — INSERT가 0행을 바꾸면 다른 보정·재분석이 먼저 그 버전을 가져간
  // 것이므로 409 base_version_stale로 접는다(500으로 새면 안 된다). 감사는 그
  // 판정 **뒤에만** 쓴다.
  const confidenceBasisRef = prose(confidence.basisCode, confidence.basisParams);
  const written = db.transaction((): boolean => {
    const res = db.run(
      `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(analysis_id, version_no) DO NOTHING`,
      [
        versionId,
        analysisId,
        newVersionNo,
        JSON.stringify(outcome.payload),
        outcome.changelog,
        spec.by,
        now,
        confidence.grade,
        confidence.chainHops,
        encodeProseRef(confidenceBasisRef),
      ],
    );
    if (res.changes === 0) return false;
    db.run("UPDATE market_sizing_analysis SET output_locale = ? WHERE id = ?", [locale, analysisId]);
    insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: versionId,
      payload: outcome.payload,
      locale,
      createdBy: spec.by,
      createdAt: now,
    });
    appendAudit(db, {
      actor: spec.by,
      action: "market_sizing_analysis.correct",
      target: `${analysisId}:v${newVersionNo}`,
      now,
    });
    if (outcome.unpinned) {
      appendAudit(db, {
        actor: spec.by,
        action: "market_sizing_analysis.unpinned",
        target: `${analysisId}:v${newVersionNo}#unpin`,
        now,
      });
    }
    // 가치사슬 전파 항목 (design §6.3, 결정 5 조각 1 ①) — **같은 트랜잭션 안에서,
    // 모델 호출 없이**. A의 보정은 B의 저장 버전을 다시 쓰지 않는다: 알림 행만 만든다.
    // 갱신은 사람이 `/rerun`(+ propagation_item_id)으로 시작하고, 그 재분석은 A의
    // 최신 완료 버전(방금 저장한 이 버전)을 이미 프롬프트 문맥으로 읽는다.
    // 항목 생성이 실패하면 보정도 남기지 않는다(트랜잭션 하나 — 반쪽 쓰기 없음).
    if (analysis) {
      createPropagationItems(db, {
        originIndustryId: analysis.industry_id,
        rootChangeId: versionId,
        summary: buildPropagationSummary(payload.matrix, outcome.matrix),
        now,
      });
    }
    return true;
  })();

  if (written) {
    try {
      enqueueEagerLocalizationJobs(db, {
        entityType: "market_sizing_version",
        entityId: versionId,
        sourceLocale: locale,
        createdBy: spec.by,
      });
    } catch {
      /* Honest degradation: on-demand localization remains available. */
    }
  }

  if (!written) {
    // 다른 쓰기가 먼저 이 버전 번호를 가져갔다 — prepare의 409와 같은 모양으로 돌려준다
    // (화면은 새로 고친 뒤 다시 시도한다).
    const latestNo = ((
      db.query("SELECT MAX(version_no) m FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as {
        m: number | null;
      }
    ).m ?? baseVersionNo) as number;
    return fail(
      409,
      "base_version_stale",
      `The base version is not the latest any more (requested ${baseVersionNo}, latest ${latestNo}). Reload the screen and try again.`,
      { latest_version_no: latestNo },
    );
  }

  // 자동 연결 기회는 새 버전을 따라간다(§5.1) — 사람이 고정한 버전은 그대로.
  // 실패가 보정 자체를 실패로 만들지 않는다(파이프라인과 같은 정직한 열화).
  try {
    if (analysis) refreshAutoSizingLinks(db, analysis.industry_id, "market-sizing-correction", now);
  } catch {
    // 표시 계층이 낡음을 계속 알린다 — 보정은 유효하다.
  }

  return ok(
    {
      analysis_id: analysisId,
      version_no: newVersionNo,
      version_id: versionId,
      consistency: [],
      warnings: outcome.warnings,
      changelog: outcome.changelog,
      corrections: outcome.matrix.corrections ?? [],
      ...(outcome.unpinned ? { sourcePinning: { state: "unpinned", reason: outcome.unpinReason } } : {}),
    },
    201,
    { corrected: true },
  );
}
