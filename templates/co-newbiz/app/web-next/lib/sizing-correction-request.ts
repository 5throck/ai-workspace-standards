// 사람 보정 라우트의 공통 앞단 — 인증·권한·거부 조건·기준 버전 로드 (design
// 2026-12-12-s1-consistency §5.2). 미리보기와 저장 두 라우트가 **같은** 거부
// 조건을 쓰게 하려고 한 곳에 모은다(미리보기가 통과한 요청이 저장에서 다른
// 이유로 거부되면 화면이 거짓말을 한다).
//
// 거부 조건(§5.2 표):
//  - 인증 없음 → 401, 분석가 미만 → 403 (형제 라우트와 같은 가드)
//  - 분석 없음 → 404
//  - `reason` 비어 있음 → 400
//  - `base_version_no` ≠ 최신 버전 → 409 (낙관적 동시성)
//  - `status ≠ 'completed'` 또는 `rerun_in_progress = 1` → 409
//  - 페이로드가 매트릭스 구조를 갖추지 못함 → 422 matrix_incomplete
import type { Database } from "bun:sqlite";
import { getDb } from "../../../db/client.ts";
import { authenticate, requireBusinessActor } from "./auth.ts";
import { badRequest, fail, notFound } from "./envelope.ts";
import { isCompleteSizingMatrix } from "./market-sizing.ts";
import { classifyStoredVersionGrounding } from "./s1-grounding.ts";
import type { CorrectionPayload, CorrectionRequest, CorrectionStepSummary } from "./sizing-correction.ts";

export interface CorrectionBase {
  db: Database;
  analysisId: string;
  userId: string;
  /** 저장이 만들 버전 번호 — 최신 + 1 (동시성 확인 뒤에 계산한다). */
  newVersionNo: number;
  baseVersionNo: number;
  payload: CorrectionPayload;
  request: CorrectionRequest;
}

type PrepareResult = { ok: true; base: CorrectionBase } | { ok: false; response: Response };

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

export async function prepareCorrection(request: Request, params: Promise<{ id: string }>): Promise<PrepareResult> {
  const auth = authenticate(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Matrix corrections require the analyst role or higher.",
  });
  if (denied) return { ok: false, response: denied };

  const { id } = await params;
  const db = getDb();
  const analysis = db
    .query("SELECT id, status, rerun_in_progress FROM market_sizing_analysis WHERE id = ?")
    .get(id) as { id: string; status: string; rerun_in_progress: number } | null;
  if (!analysis) return { ok: false, response: notFound("Analysis not found.") };

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, response: badRequest("invalid_json", "Request body must be JSON.") };
  }
  if (typeof body !== "object" || body === null) {
    return { ok: false, response: badRequest("invalid_body", "Request body must be a JSON object.") };
  }
  const b = body as Record<string, unknown>;
  const baseVersionNo = b.base_version_no;
  if (!isInt(baseVersionNo) || baseVersionNo < 1) {
    return { ok: false, response: badRequest("invalid_base_version", "base_version_no must be a version number.") };
  }
  const modeRaw = b.mode === undefined || b.mode === null ? "keep" : b.mode;
  if (modeRaw !== "keep" && modeRaw !== "unpin") {
    return { ok: false, response: badRequest("invalid_correction_mode", "mode must be 'keep' (default) or 'unpin'.") };
  }
  const mode = modeRaw as "keep" | "unpin";
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (mode === "unpin") {
    if (!reason) {
      return { ok: false, response: badRequest("unpin_reason_required", "Unpinning requires a non-empty reason.") };
    }
    if (b.confirm !== true) {
      return { ok: false, response: badRequest("unpin_confirmation_required", "Unpinning requires confirm: true.") };
    }
  } else if (!reason) {
    return { ok: false, response: badRequest("reason_required", "A correction reason is required.") };
  }
  if (!Array.isArray(b.changes)) {
    return { ok: false, response: badRequest("invalid_changes", "changes must be an array of correction items.") };
  }

  // 진행 중/미완료 분석은 보정 대상이 아니다 — 저장 전 정합 점검의 전제(완료 버전)가
  // 깨진 상태에서 새 버전을 만들면 "최신 완료 버전" 소비처가 어긋난다.
  // 아래 message는 모두 영어 개발자 문면이다(카탈로그 `errors.codes.*`가 사용자 문구를
  // 로컬라이즈한다 — 이 파일의 위쪽 검사들과 같은 규칙, lib/error-messages.ts).
  if (analysis.status !== "completed" || analysis.rerun_in_progress) {
    return {
      ok: false,
      response: fail(
        409,
        "not_correctable",
        "This analysis is not completed or is being rerun — try again once it finishes.",
        {
          status: analysis.status,
          rerun_in_progress: analysis.rerun_in_progress,
        },
      ),
    };
  }

  const latestRows = db
    .query(
      `SELECT version_no, payload FROM market_sizing_version
       WHERE analysis_id = ? AND invalidated_at IS NULL
         AND COALESCE(json_extract(payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
       ORDER BY version_no DESC LIMIT 25`,
    )
    .all(id) as Array<{ version_no: number; payload: string }>;
  const latest = latestRows.find((r) => classifyStoredVersionGrounding(r.payload).grounded) ?? null;
  if (!latest) {
    return {
      ok: false,
      response: fail(409, "no_version", "This analysis has no stored version — run the analysis first."),
    };
  }
  if (latest.version_no !== baseVersionNo) {
    return {
      ok: false,
      response: fail(
        409,
        "base_version_stale",
        `The base version is not the latest any more (requested ${baseVersionNo}, latest ${latest.version_no}). Reload the screen and try again.`,
        { latest_version_no: latest.version_no },
      ),
    };
  }
  // D-4 — the next version number is MAX(version_no over all rows including
  // quarantined rows) + 1; a quarantined row never frees its number.
  const maxVersionNo =
    (
      db.query("SELECT MAX(version_no) AS m FROM market_sizing_version WHERE analysis_id = ?").get(id) as {
        m: number | null;
      }
    ).m ?? latest.version_no;
  const nextVersionNo = Math.max(latest.version_no, maxVersionNo) + 1;

  let parsed: unknown;
  try {
    parsed = JSON.parse(latest.payload) as unknown;
  } catch {
    return {
      ok: false,
      response: fail(422, "matrix_incomplete", "The base version's payload could not be parsed."),
    };
  }
  const payload = parsed as CorrectionPayload | null;
  if (!payload || typeof payload !== "object" || !isCompleteSizingMatrix((payload as { matrix?: unknown }).matrix)) {
    return {
      ok: false,
      response: fail(
        422,
        "matrix_incomplete",
        "The base version's matrix is not structurally complete — a correction cannot re-derive it. Rerun the analysis.",
      ),
    };
  }
  // 요약은 형태가 깨진 항목을 걸러 쓴다(임의 JSON 페이로드 방어).
  const summaries = Array.isArray(payload.stepSummaries)
    ? payload.stepSummaries.filter(
        (s): s is CorrectionStepSummary =>
          typeof s === "object" &&
          s !== null &&
          typeof (s as CorrectionStepSummary).step === "number" &&
          typeof (s as CorrectionStepSummary).summary === "string",
      )
    : [];
  const base: CorrectionPayload = { ...payload, stepSummaries: summaries };

  return {
    ok: true,
    base: {
      db,
      analysisId: id,
      userId: ctx.userId,
      baseVersionNo,
      newVersionNo: nextVersionNo,
      payload: base,
      request: {
        base_version_no: baseVersionNo,
        new_version_no: nextVersionNo,
        reason,
        changes: b.changes as CorrectionRequest["changes"],
        by: ctx.userId,
        at: new Date().toISOString(),
        mode,
        ...(mode === "unpin" ? { confirm: true } : {}),
      },
    },
  };
}
