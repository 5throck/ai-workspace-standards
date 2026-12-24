// 세그먼트 축 재매핑 라우트의 공통 앞단 — 인증·권한·본문·버전·축 로드 (design
// 2026-12-12-s1-consistency §6.4). 미리보기와 적용이 **같은** 계산을 쓰게 하려고
// 한 곳에 모은다: 미리보기가 통과시킨 요청을 적용이 다른 이유로 거부하면 화면이
// 거짓말을 한다(`sizing-correction-request.ts`와 같은 이유, §5.5 규칙 2).
//
// 거부 조건:
//  - 인증 없음 → 401, 분석가 미만 → 403, 에이전트 주체 → 403 human_only
//    (사상은 사람의 진술이다 — boundary #2, §6.4 "자동 사상은 하지 않는다")
//  - 분석 없음 → 404
//  - `from_version_no`/`to_version_no`가 정수가 아니거나 같음 → 400
//  - 그 번호의 버전이 이 분석에 없음 → 400
//  - 두 버전 중 하나의 축을 읽을 수 없음 → 400 invalid_request, details.reason
//    segment_axis_unreadable
//    (축을 말할 수 없으면 사상을 검증할 수도 없다 — #1149 게이트의 "말할 수
//    없는 축은 아무것도 거부하지 않는다"와 반대 상황이다: 여기서는 축이 요청의
//    대상 그 자체다)
//  - 사상 입력이 두 축에 비추어 유도되지 않음 → 400 invalid_request,
//    details.reason이 어느 검사인지 말한다(순수 검증기의 사유)
//  - `unmapped_policy`가 `"drop"`이 아닌 다른 값 → 400 invalid_request
import type { Database } from "bun:sqlite";
import { getDb } from "../../../db/client.ts";
import { authenticate, humanOnlyDenied, requireBusinessActor } from "./auth.ts";
import { badRequest, fail, notFound } from "./envelope.ts";
import { readSizingSegmentAxis, readSizingSegments } from "./sizing-payload.ts";
import {
  planSegmentRemap,
  validateSegmentRemapMapping,
  type SegmentAxisCode,
  type SegmentRemapPair,
  type SegmentRemapPlan,
  type SegmentRemapTarget,
} from "./segment-remap.ts";
import {
  readAnalysisVersion,
  readSegmentRemapTargets,
  type SegmentAxisVersionRow,
} from "../../../db/repositories/segment-axis-remap.repository.ts";

export interface SegmentRemapBase {
  db: Database;
  analysisId: string;
  userId: string;
  /** always "cookie" — the human-only guard above admits nothing else. */
  via: "cookie" | "bearer";
  fromVersion: SegmentAxisVersionRow;
  toVersion: SegmentAxisVersionRow;
  fromAxis: SegmentAxisCode[];
  toAxis: SegmentAxisCode[];
  mapping: SegmentRemapPair[];
  targets: SegmentRemapTarget[];
  plan: SegmentRemapPlan;
  /** `none` = 미해결 없음, `drop` = 사람이 버리고 가기로 명시했다. */
  unmappedPolicy: "none" | "drop";
  at: string;
}

type PrepareResult = { ok: true; base: SegmentRemapBase } | { ok: false; response: Response };

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

export async function prepareSegmentRemap(request: Request, params: Promise<{ id: string }>): Promise<PrepareResult> {
  const auth = authenticate(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  const ctx = auth.auth;
  const denied = humanOnlyDenied(
    ctx,
    "Segment-axis mappings are human-only (boundary #2) — a machine that decides which old code becomes which new code leaves quietly wrong numbers behind.",
  );
  if (denied) return { ok: false, response: denied };
  {
    const d = requireBusinessActor(ctx, "write", {
      viewerMessage: "Segment-axis remapping requires the analyst role or higher.",
    });
    if (d) return { ok: false, response: d };
  }

  const { id } = await params;
  const db = getDb();
  const analysis = db.query("SELECT id FROM market_sizing_analysis WHERE id = ?").get(id) as { id: string } | null;
  if (!analysis) return { ok: false, response: notFound("Analysis not found.") };

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, response: badRequest("invalid_json", "Request body must be JSON.") };
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, response: badRequest("invalid_body", "Request body must be a JSON object.") };
  }
  const b = body as Record<string, unknown>;

  const fromNo = b.from_version_no;
  const toNo = b.to_version_no;
  if (!isInt(fromNo) || fromNo < 1) {
    return {
      ok: false,
      response: fail(400, "invalid_request", "from_version_no must be a version number.", {
        reason: "invalid_version",
      }),
    };
  }
  if (!isInt(toNo) || toNo < 1) {
    return {
      ok: false,
      response: fail(400, "invalid_request", "to_version_no must be a version number.", { reason: "invalid_version" }),
    };
  }
  if (fromNo === toNo) {
    return {
      ok: false,
      response: fail(
        400,
        "invalid_request",
        "from_version_no and to_version_no must be different versions — a remap carries references from one axis onto another.",
        { reason: "invalid_version" },
      ),
    };
  }
  if (b.unmapped_policy !== undefined && b.unmapped_policy !== "drop") {
    return {
      ok: false,
      response: fail(
        400,
        "invalid_request",
        'unmapped_policy may only be "drop" (accept the unmapped old codes as dropped) or omitted (resolve them).',
        { reason: "invalid_unmapped_policy" },
      ),
    };
  }

  const fromVersion = readAnalysisVersion(db, id, fromNo);
  if (!fromVersion) {
    return {
      ok: false,
      response: fail(400, "invalid_request", `Version v${fromNo} does not belong to this analysis.`, {
        reason: "unknown_version",
        version_no: fromNo,
        which: "from",
      }),
    };
  }
  const toVersion = readAnalysisVersion(db, id, toNo);
  if (!toVersion) {
    return {
      ok: false,
      response: fail(400, "invalid_request", `Version v${toNo} does not belong to this analysis.`, {
        reason: "unknown_version",
        version_no: toNo,
        which: "to",
      }),
    };
  }

  const fromAxisRaw = readSizingSegmentAxis(fromVersion.payload);
  const toAxisRaw = readSizingSegmentAxis(toVersion.payload);
  if (fromAxisRaw.codes.length === 0) {
    return {
      ok: false,
      response: fail(
        400,
        "invalid_request",
        `Version v${fromNo} has no readable segment axis, so a mapping cannot be checked against it.`,
        {
          reason: "segment_axis_unreadable",
          version_no: fromNo,
          which: "from",
        },
      ),
    };
  }
  if (toAxisRaw.codes.length === 0) {
    return {
      ok: false,
      response: fail(
        400,
        "invalid_request",
        `Version v${toNo} has no readable segment axis, so a mapping cannot be written onto it.`,
        {
          reason: "segment_axis_unreadable",
          version_no: toNo,
          which: "to",
        },
      ),
    };
  }
  // 표시용 라벨은 페이로드의 `matrix.segments`에서 온다(축 코드만 있고 라벨을
  // 말할 수 없는 레거시 상수 축이면 코드가 곧 라벨이다 — 지어내지 않는다).
  const fromLabels = new Map(readSizingSegments(fromVersion.payload).map((s) => [s.code, s.label]));
  const toLabels = new Map(readSizingSegments(toVersion.payload).map((s) => [s.code, s.label]));
  const fromAxis: SegmentAxisCode[] = fromAxisRaw.codes.map((code) => ({
    code,
    label: fromLabels.get(code) ?? code,
  }));
  const toAxis: SegmentAxisCode[] = toAxisRaw.codes.map((code) => ({
    code,
    label: toLabels.get(code) ?? code,
  }));

  const validated = validateSegmentRemapMapping(b.mapping, fromAxis, toAxis);
  if (!validated.ok) {
    const r = validated.rejection;
    return { ok: false, response: fail(400, "invalid_request", r.message, { reason: r.reason, ...r.details }) };
  }

  const unmappedPolicy: "none" | "drop" = b.unmapped_policy === "drop" ? "drop" : "none";
  const targets = readSegmentRemapTargets(db, toVersion.id);
  const plan = planSegmentRemap(targets, validated.mapping, toAxis, {
    dropUnmapped: unmappedPolicy === "drop",
  });

  return {
    ok: true,
    base: {
      db,
      analysisId: id,
      userId: ctx.userId,
      via: ctx.via,
      fromVersion,
      toVersion,
      fromAxis,
      toAxis,
      mapping: validated.mapping,
      targets,
      plan,
      unmappedPolicy,
      at: new Date().toISOString(),
    },
  };
}

/** The wire shape both routes return — one shape, so the screen cannot show a row
 *  that the apply route would not write. */
export function segmentRemapBody(base: SegmentRemapBase) {
  const { plan } = base;
  return {
    analysis_id: base.analysisId,
    from: { version_id: base.fromVersion.id, version_no: base.fromVersion.version_no, axis: base.fromAxis },
    to: { version_id: base.toVersion.id, version_no: base.toVersion.version_no, axis: base.toAxis },
    mapping: base.mapping,
    unmapped_policy: base.unmappedPolicy,
    unmapped_codes: plan.unmapped_codes,
    dropped_codes: plan.dropped_codes,
    rows: plan.rows,
    unmapped: plan.unmapped,
    legacy: plan.legacy,
    unchanged: plan.unchanged,
    unused_from: plan.unused_from,
    affected: plan.affected,
    violations: plan.violations,
    can_apply: plan.can_apply,
  };
}
