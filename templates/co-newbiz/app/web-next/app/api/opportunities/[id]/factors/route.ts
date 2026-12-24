// 기회별 평가 요인 — 자동 도출(POST), 수동 추가(PUT), 삭제(DELETE).
// 요인은 opportunity.factors_json(0051)에 영속되고 매력도 평가의 근거로 쓰인다.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../lib/envelope.ts";
import {
  deriveAndSaveFactors,
  loadOpportunityWithFactors,
  readFactors,
  saveFactors,
} from "../../../../../lib/opportunity-factors.ts";
import { route } from "../../../../../lib/route.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { localizeProseDeep } from "../../../../../lib/localization/server-prose.ts";
import { overlayLocalized } from "../../../../../lib/localization/read.ts";
import { detectLegacyProse } from "../../../../../lib/localization/legacy-prose.ts";

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "read");
    if (denied) return denied;
  }
  const { id } = await params;
  const locale = await resolveRequestLocale(request, auth.auth);
  const loaded = loadOpportunityWithFactors(id);
  if (!loaded) return notFound();
  const payload = { opportunity: loaded.factors.opportunity, risk: loaded.factors.risk };
  const legacyProse = detectLegacyProse("opportunity_factors", payload);
  const overlaid = overlayLocalized(payload, "opportunity_factors", id, locale, { db: getDb() });
  return ok(
    {
      factors: localizeProseDeep({ opportunity: overlaid.opportunity, risk: overlaid.risk }, locale),
      ...(overlaid._localization ? { _localization: overlaid._localization } : {}),
      legacyProse,
      source: loaded.source,
    },
    200,
  );
});

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "Factor auto-derivation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const row = db
    .query("SELECT id, name, market_scope, value_chain_node, rationale FROM opportunity WHERE id = ?")
    .get(id) as {
    id: string;
    name: string;
    market_scope: string | null;
    value_chain_node: string | null;
    rationale: string | null;
  } | null;
  if (!row) return notFound();
  const { factors, source, failed, error } = await deriveAndSaveFactors(db, row, {
    outputLocale,
    actor: auth.auth.userId,
  });
  appendAudit(db, {
    actor: auth.auth.userId,
    action: failed ? "opportunity.factors.derive_failed" : "opportunity.factors.derive",
    target: id,
    now: new Date().toISOString(),
  });
  return ok({ factors: localizeProseDeep(factors, outputLocale), source, failed, error }, 200);
});

export const PUT = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "Factor registration requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { type?: string; text?: string } | null;
  const type = body?.type === "risk" ? "risk" : body?.type === "opportunity" ? "opportunity" : null;
  const text = body?.text?.trim();
  if (!type || !text) return badRequest("invalid_request", "type (opportunity|risk) and text are required.");
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const row = db.query("SELECT factors_json, factors_source FROM opportunity WHERE id = ?").get(id) as {
    factors_json: string | null;
    factors_source: string | null;
  } | null;
  if (!row) return notFound();
  const factors = readFactors(row);
  factors[type] = [...factors[type], text].slice(0, 6);
  const source = row.factors_source ? `${row.factors_source}+manual` : "manual";
  saveFactors(db, id, factors, source, { outputLocale, actor: auth.auth.userId });
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "opportunity.factors.update",
    target: `${id}:add:${type}`,
    now: new Date().toISOString(),
  });
  return ok({ factors: localizeProseDeep(factors, outputLocale), source }, 200);
});

export const DELETE = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "Factor deletion requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { type?: string; index?: number } | null;
  const type = body?.type === "risk" ? "risk" : body?.type === "opportunity" ? "opportunity" : null;
  const index = body?.index;
  if (!type || typeof index !== "number") return badRequest("invalid_request", "type and index are required.");
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const row = db.query("SELECT factors_json, factors_source FROM opportunity WHERE id = ?").get(id) as {
    factors_json: string | null;
    factors_source: string | null;
  } | null;
  if (!row) return notFound();
  const factors = readFactors(row);
  factors[type] = factors[type].filter((_x, i) => i !== index);
  saveFactors(db, id, factors, row.factors_source ?? "manual", { outputLocale, actor: auth.auth.userId });
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "opportunity.factors.update",
    target: `${id}:remove:${type}:${index}`,
    now: new Date().toISOString(),
  });
  return ok({ factors: localizeProseDeep(factors, outputLocale) }, 200);
});
