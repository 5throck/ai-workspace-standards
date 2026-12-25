// 외부 성장률 참조 — 사람이 출처와 함께 기록·갱신한다(ADR: 보정 루프 설계문서
// 2026-09-18-s1-growth-gap-calibration). 기록된 참조는 재분석 때 LLM 선험보다
// 우선하며, 이것이 "재분석 = 단순 반복"을 끊는 첫 고리다.
import { authenticate, callPathOf, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../../../lib/envelope.ts";
import { getDb } from "../../../../../../../../db/client.ts";
import {
  appendExternalReference,
  deriveReferenceView,
  latestExternalReferenceRow,
  listExternalReferences,
  resolveExternalReference,
  resolveExternalReferenceForScope,
  supersedeExternalReference,
  validateExternalReferenceInput,
} from "../../../../../../lib/market-calibration.ts";

export async function GET(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { industryId } = await params;
  // §7.3/§10.1 GET contract: ?market_geography=domestic|global filter. "both",
  // arrays/multiple values or any other value → 400 invalid_market_geography.
  const url = new URL(request.url);
  const geoValues = url.searchParams.getAll("market_geography");
  let geoFilter: "domestic" | "global" | null = null;
  if (geoValues.length > 1) {
    return badRequest(
      "invalid_market_geography",
      "market_geography must be a single value: 'domestic' or 'global' (no 'both', no arrays).",
    );
  }
  if (geoValues.length === 1) {
    const raw = geoValues[0];
    if (raw === "domestic" || raw === "global") geoFilter = raw;
    else {
      return badRequest(
        "invalid_market_geography",
        "market_geography must be a single value: 'domestic' or 'global' (no 'both', no arrays).",
      );
    }
  }
  const db = getDb();
  if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(industryId)) return notFound();
  // { reference, latest } — additive shape (design 2026-11-13 §3.3b). reference
  // is the active row (superseded excluded); latest is the newest row REGARDLESS
  // of supersession. When a geography filter is supplied both are scoped to it.
  // Legacy NULL geography is presented as "unspecified" — never as domestic.
  const activeRaw = geoFilter
    ? resolveExternalReferenceForScope(db, industryId, geoFilter)
    : resolveExternalReference(db, industryId);
  const latestRaw = geoFilter
    ? (listExternalReferences(db, industryId, geoFilter)[0] ?? null)
    : latestExternalReferenceRow(db, industryId);
  return ok({
    reference: activeRaw ? deriveReferenceView(activeRaw) : null,
    latest: latestRaw ? deriveReferenceView(latestRaw) : null,
  });
}

export async function PUT(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Recording external references requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { industryId } = await params;
  const body = await request.json().catch(() => null);
  const validated = validateExternalReferenceInput(body);
  if (!validated.ok) {
    return fail(validated.status as 400 | 422, validated.code, validated.message, validated.details);
  }
  const db = getDb();
  if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(industryId)) return notFound();
  const v = validated.value;
  const reference = appendExternalReference(db, {
    industry_id: industryId,
    source_label: v.source_label,
    source_url: v.source_url,
    target_year: v.target_year,
    external_cagr_pct: v.external_cagr_pct,
    external_size_b: v.external_size_b,
    market_geography: v.market_geography,
    base_year: v.base_year,
    base_size_b: v.base_size_b,
    captured_from: "user",
    created_by: auth.auth.userId,
    via: callPathOf(auth.auth),
  });
  return ok({ reference: deriveReferenceView(reference) }, 201);
}

// DELETE = 폐기(supersede), 물리 삭제가 아니다 (amendment 2026-11-12c) — 행은
// 지워지지 않고 superseded_at만 남는다(추가 전용 보존). 완료된 분석은 당시
// 참조를 유지하고, 다음 재분석부터 폴백 사다리(웹 검색 > LLM 선험)가 다시
// 동작한다. 감사는 supersedeExternalReference 안에서 첫 폐기에만 기록된다
// (재호출은 멱등 no-op — 200에 본 행을 다시 실어 돌려준다).
export async function DELETE(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Superseding external references requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { industryId } = await params;
  const body = (await request.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id?.trim()) return badRequest("id_required", "The id of the reference to supersede is required.");
  const db = getDb();
  if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(industryId)) return notFound();
  const reference = supersedeExternalReference(db, industryId, body.id.trim(), auth.auth.userId);
  if (!reference) return notFound("No such external reference for this industry.");
  return ok({ reference: deriveReferenceView(reference) });
}
