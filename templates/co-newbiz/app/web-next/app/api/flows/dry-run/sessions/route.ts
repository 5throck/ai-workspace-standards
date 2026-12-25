// 2026-09-15-runtime-pm-agent-orchestration §6.6 / 화면 설계 2026-10-24 §6.3 —
// /api/flows/dry-run/sessions — 드라이런 세션 목록(GET)과 생성(POST).
// 생성은 검증 + 비용 추정까지만 하고 실행하지 않는다(§6.2: 실행은 별도
// 확인 단계를 통과한다). GET은 analyst+ 읽기, POST는 analyst+ 쓰기
// (requireBusinessActor, ADR-0146 — admin은 role_forbidden).
// 가시성: 세션은 엔터티(딜)에 묶이지 않는 실험 아티팩트라 프로젝트 멤버십
// 스코프가 없다 — /api/flows/runs 의 공개 축(opportunity 행 전체 공개)과
// 동일하게 비즈니스 액터 전체가 목록을 본다(created_by 노출, mine=1 필터 제공).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { isLocale } from "../../../../../i18n/config.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import {
  createDryRunSession,
  defaultCompareLocales,
  listDryRunSessions,
  purgeExpiredDryRunSessions,
} from "../../../../../lib/dry-run.ts";
import { badRequest, ok, unprocessable } from "../../../../../lib/envelope.ts";
import { catalogText } from "../../../../../lib/localization/prose.ts";
import { route } from "../../../../../lib/route.ts";

export const GET = route(async (request: Request) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const guard = requireBusinessActor(auth.auth, "read");
  if (guard) return guard;

  const mine = new URL(request.url).searchParams.get("mine")?.trim() === "1";
  const purged = purgeExpiredDryRunSessions();
  const sessions = listDryRunSessions({ createdBy: mine ? auth.auth.userId : null });
  return ok(sessions, 200, { count: sessions.length, purgedExpired: purged });
});

export const POST = route(async (request: Request) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const guard = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Dry-run session creation requires the analyst role or higher.",
  });
  if (guard) return guard;

  const body = (await request.json().catch(() => null)) as {
    promptKey?: string;
    overrideSystem?: string | null;
    overrideTemplate?: string | null;
    overrideAgentKey?: string | null;
    outputLocale?: string | null;
    locale?: string | null;
    compareLocales?: unknown;
    compare?: boolean;
    compareLocale?: string | null;
  } | null;
  if (!body?.promptKey || typeof body.promptKey !== "string") {
    return badRequest("invalid_request", "promptKey is required.");
  }
  for (const field of ["overrideSystem", "overrideTemplate", "overrideAgentKey", "compareLocale"] as const) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string") {
      return badRequest("invalid_request", `${field} must be a string.`);
    }
  }
  const explicitLocale = body.outputLocale ?? body.locale ?? null;
  if (explicitLocale !== null && typeof explicitLocale !== "string") {
    return badRequest("invalid_locale", "outputLocale must be a locale code.");
  }
  if (explicitLocale !== null && !isLocale(explicitLocale)) {
    return badRequest(
      "invalid_locale",
      `outputLocale '${explicitLocale}' is not a supported active or preview locale.`,
    );
  }
  const viewerLocale =
    explicitLocale !== null ? explicitLocale : await resolveRequestLocale(request, auth.auth, { explicit: null });
  let compareLocales: unknown;
  if (body.compareLocales !== undefined) compareLocales = body.compareLocales;
  else if (body.compare === true) compareLocales = defaultCompareLocales();
  else if (body.compare === false) compareLocales = null;
  const r = createDryRunSession({
    promptKey: body.promptKey,
    overrideSystem: typeof body.overrideSystem === "string" ? body.overrideSystem : null,
    overrideTemplate: typeof body.overrideTemplate === "string" ? body.overrideTemplate : null,
    overrideAgentKey: typeof body.overrideAgentKey === "string" ? body.overrideAgentKey : null,
    outputLocale: viewerLocale,
    compareLocales,
    compareLocale: typeof body.compareLocale === "string" ? body.compareLocale : null,
    createdBy: auth.auth.userId,
  });
  if (!r.ok) {
    const status =
      r.code === "unknown_prompt" ||
      r.code === "unknown_agent" ||
      r.code === "invalid_locale" ||
      r.code === "invalid_locale_pair"
        ? 400
        : 422;
    return (status === 400 ? badRequest : unprocessable)(r.code, r.reason);
  }
  appendAudit(getDb(), {
    actor: auth.auth.userId,
    action: "dry_run.session.create",
    target: r.session.id,
    now: new Date().toISOString(),
  });
  return ok({ session: r.session, estimate: r.estimate }, 201, {
    note: catalogText(viewerLocale, "components.dryRun.routes.sessionCreated"),
  });
});
