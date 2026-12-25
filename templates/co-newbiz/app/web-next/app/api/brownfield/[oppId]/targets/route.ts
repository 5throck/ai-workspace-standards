// S6 대상 후보 발굴 — 기회별 Long List 목록(+체크리스트 정의) / 후보 등록 /
// Target Universe 정의 (ADR-0094).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../lib/envelope.ts";
import {
  createTarget,
  findDuplicateTarget,
  listTargets,
  longListCandidateGaps,
  screeningItemsForLocale,
  screeningSummary,
} from "../../../../../lib/brownfield-targets.ts";
import { buildEvalSummary, computeEvalScore, targetEvalStates } from "../../../../../lib/brownfield-eval-criteria.ts";
import { promotedCarrierResponse, trackConflictResponse } from "../../../../../lib/route-track-guard.ts";
import { directionRecordKeys } from "../../../../../lib/universe-direction.ts";
import { evalDraftView } from "../../../../../lib/brownfield-eval-draft-view.ts";
import { opportunityGrandfathered } from "../../../../../lib/process-flow.ts";
import { resolveS1Reference, s1ReferenceSummary } from "../../../../../lib/s1-reference.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale } from "../../../../../lib/stage-prose.ts";
import { overlayLocalized } from "../../../../../lib/localization/read.ts";
import { localizeProseDeep } from "../../../../../lib/localization/server-prose.ts";
import { detectLegacyProse } from "../../../../../lib/localization/legacy-prose.ts";
import { replaceLocalizedSourceRows } from "../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../lib/localization/enqueue.ts";
import type { Locale } from "../../../../../i18n/config.ts";
import { overlayBrownfieldTargetRow } from "../../../../../lib/localization/s5-s7.ts";

export async function GET(request: Request, { params }: { params: Promise<{ oppId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { oppId } = await params;
  const db = getDb();
  const opp = db
    .query("SELECT id, name, target_universe_json, created_at FROM opportunity WHERE id = ?")
    .get(oppId) as {
    id: string;
    name: string;
    target_universe_json: string | null;
    created_at: string | null;
  } | null;
  if (!opp) return notFound();
  const targets = listTargets(oppId);
  // design 2026-11-21-s67-completion-visibility §API C — per-target `gaps` is
  // longListCandidateGaps verbatim, BUT grandfathered opportunities emit [] for
  // every row: the S6 predicate skips the per-candidate check for them (raw row
  // count coverage), so flagging rows the engine counts as covered would put a
  // contradiction on the same screen. One engine rule, one exported helper.
  const grandfathered = opportunityGrandfathered(opp);
  let rawUniverse: unknown = null;
  try {
    rawUniverse = opp.target_universe_json ? JSON.parse(opp.target_universe_json) : null;
  } catch {
    /* treat as unset */
  }
  const locale = (await resolveRequestLocale(request, auth.auth, { db })) as Locale;
  let universe: unknown = rawUniverse;
  let legacyProse: ReturnType<typeof detectLegacyProse> | null = null;
  if (rawUniverse && typeof rawUniverse === "object" && !Array.isArray(rawUniverse)) {
    const hasRows = !!db
      .query(
        "SELECT 1 AS ok FROM localized_content WHERE entity_type = 'opportunity_target_universe' AND entity_id = ? AND superseded_at IS NULL LIMIT 1",
      )
      .get(oppId);
    legacyProse = hasRows
      ? { legacy: false, fields: [], language: null }
      : detectLegacyProse("opportunity_target_universe", rawUniverse);
    universe = localizeProseDeep(
      overlayLocalized(rawUniverse, "opportunity_target_universe", oppId, locale, { db }),
      locale,
    );
  }
  const s1Ref = resolveS1Reference(db, oppId, { purpose: "industry_market" });
  return ok(
    {
      opportunity: { id: opp.id, name: opp.name },
      universe,
      legacyProse,
      s1_reference: s1ReferenceSummary(s1Ref),
      checklist: screeningItemsForLocale(locale).map((i) => ({
        id: i.id,
        text: i.text,
        mandatory: i.mandatory,
        waiver_eligible: i.waiver_eligible,
      })),
      targets: targets.map((t) => {
        // S7 랭킹은 재무·기술 평가(ADR-0139) 기준으로 매긴다 — t-01~09
        // 체크리스트(screening_summary)는 위원회 심의의 판정 근거로 쓰고,
        // Long List 단계의 스코어·정렬에는 쓰지 않는다(사용자 요청, 2026-09-15).
        const evalScores = computeEvalScore(targetEvalStates(oppId, t.id, auth.auth.userId));
        return overlayBrownfieldTargetRow(
          {
            ...t,
            gaps: grandfathered ? [] : longListCandidateGaps(t),
            screening_summary: screeningSummary(t),
            // ADR-0200 §5.1/§8 A8: every origin counts; per-category `judged_by_source` + `unreviewed`, plus `unreviewed_total`.
            eval_summary: buildEvalSummary(evalScores),
            // ADR-0200 §8 A8: version history + run state only (no provisional score — verdicts are applied directly).
            eval_draft: evalDraftView(db, t.id),
          },
          locale,
          db,
        );
      }),
    },
    200,
  );
}

// Target Universe 정의 저장 — S6 완료기준(선정 기준·커버리지 범위·최소 후보 수).
// opportunity.target_universe_json (마이그레이션 0062, ADR-0094).
export async function PUT(request: Request, { params }: { params: Promise<{ oppId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Target Universe definition requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId } = await params;
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, ctx, { db: getDb() }));
  const body = (await request.json().catch(() => null)) as {
    definition?: string;
    criteria?: string[];
    scope?: string;
    financial_criteria?: string;
    min_long_list?: number;
    direction?: unknown;
    evidence?: unknown;
    origin?: unknown;
    drafted?: unknown;
  } | null;
  const definition = body?.definition?.trim();
  if (!definition) return badRequest("invalid_request", "definition (evaluation target direction) is required.");
  const db = getDb();
  const existingRow = db.query("SELECT target_universe_json FROM opportunity WHERE id = ?").get(oppId) as
    | { target_universe_json: string | null }
    | undefined;
  if (!existingRow) return notFound();
  let existing: {
    [key: string]: unknown;
    criteria?: string[];
    scope?: string | null;
    financial_criteria?: string | null;
    min_long_list?: number;
  } = {};
  try {
    existing = existingRow.target_universe_json ? JSON.parse(existingRow.target_universe_json) : {};
  } catch {
    /* treat as unset */
  }
  const minLongList =
    typeof body?.min_long_list === "number" && body.min_long_list > 0 ? Math.floor(body.min_long_list) : 3;
  // criteria/scope는 이제 화면에서 입력받지 않는다(S7 재무·기술 평가 레이어와
  // 용어·역할이 겹쳐 제거됨, ADR-0139 후속) — 생략 시 기존 값을 그대로 보존한다.
  // financial_criteria(DEC-20261111-05, design §5.1)는 S7 t-08이 비교하는
  // `유니버스 정의의 재무 기준`의 저장소다 — 같은 ADR-0139 보존 의미론(생략 시
  // 기존 값 유지), 600자 상한(viability 400자에 손 편집 여유를 더한 상한).
  const universe = {
    definition,
    criteria: body?.criteria ? body.criteria.map((c) => c.trim()).filter(Boolean) : (existing.criteria ?? []),
    scope: body?.scope !== undefined ? body.scope?.trim() || null : (existing.scope ?? null),
    financial_criteria:
      body?.financial_criteria !== undefined
        ? body.financial_criteria?.trim().slice(0, 600) || null
        : (existing.financial_criteria ?? null),
    min_long_list: minLongList,
    // Direction-review keys (design 2026-11-17 §5.4) are additive and come AFTER
    // `definition`, which must stay the first key (deal-shapes/recommend reads
    // the first 600 chars of the raw JSON). Preserve-when-absent; null clears.
    ...directionRecordKeys(existing, body ?? {}),
  };
  const now = new Date().toISOString();
  db.transaction(() => {
    db.run("UPDATE opportunity SET target_universe_json = ? WHERE id = ?", [JSON.stringify(universe), oppId]);
    replaceLocalizedSourceRows(db, {
      entityType: "opportunity_target_universe",
      entityId: oppId,
      payload: universe,
      locale: outputLocale,
      createdBy: ctx.userId,
      createdAt: now,
    });
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "opportunity_target_universe",
      entityId: oppId,
      sourceLocale: outputLocale,
      createdBy: ctx.userId,
    });
  } catch (err) {
    console.warn(
      `[targets] eager localization enqueue failed for ${oppId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  appendAudit(db, { actor: ctx.userId, action: "target_universe.save", target: oppId, now });
  return ok({ universe }, 200);
}

export async function POST(request: Request, { params }: { params: Promise<{ oppId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Candidate registration requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId } = await params;
  const body = (await request.json().catch(() => null)) as {
    company_name?: string;
    dart_corp_code?: string | null;
    universe_note?: string | null;
  } | null;
  const name = body?.company_name?.trim();
  if (!name) return badRequest("invalid_request", "company_name is required.");
  const db = getDb();
  if (!db.query("SELECT id FROM opportunity WHERE id = ?").get(oppId)) return notFound();
  // T-20261022-038: S6 candidate registration is a brownfield-only write surface. The
  // client gates it with TrackGate, but the server must not trust that — a greenfield
  // route decision makes the registration 409 not_applicable_track (mirror of
  // T-20261022-007's S5 guard). No route decision yet stays writable, same back-compat
  // choice as the S5 route.
  const conflict = trackConflictResponse(
    db,
    oppId,
    "brownfield",
    "S6 candidate registration is available only for a Brownfield route — this opportunity route is currently Greenfield.",
  );
  if (conflict) return conflict;
  // T-20261022-039: the Short List is the S8 subjectScope set (ADR-0143) —
  // frozen once the carrier is promoted; widening happens before S7→S8 or via
  // the ADR-0157 per-target DD path on existing members.
  const promoted = promotedCarrierResponse(
    db,
    oppId,
    "This opportunity has already been promoted to a project — change the Short List before promotion; after promotion use the ADR-0157 per-target DD path.",
  );
  if (promoted) return promoted;
  // design 2026-11-11 §5.1 (D3) — code-or-canonical duplicate match replaces
  // the bare-name 400 guard: registration is "ensure present" (idempotent).
  // A hit returns 200 with the EXISTING row + meta deduped:true and audited
  // brownfield_target.dedupe; the client treats 2xx as success and dismisses
  // the card ("already registered" degrades gracefully).
  const incomingCode = body?.dart_corp_code?.trim() || null;
  const dup = findDuplicateTarget(db, oppId, name, incomingCode);
  if (dup) {
    appendAudit(db, {
      actor: auth.auth.userId,
      action: "brownfield_target.dedupe",
      target: `${oppId}:${dup.id}`,
      now: new Date().toISOString(),
    });
    return ok(dup, 200, { deduped: true });
  }
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const target = createTarget(oppId, name, incomingCode, body?.universe_note?.trim() || null, {
    actorUserId: auth.auth.userId,
    locale,
  });
  if (target.universe_note) {
    try {
      enqueueEagerLocalizationJobs(db, {
        entityType: "brownfield_target",
        entityId: target.id,
        sourceLocale: locale,
        createdBy: auth.auth.userId,
      });
    } catch (err) {
      console.warn(
        `[targets] eager localization enqueue failed for ${target.id}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return ok(overlayBrownfieldTargetRow(target as unknown as Record<string, unknown>, locale, db), 201);
}
