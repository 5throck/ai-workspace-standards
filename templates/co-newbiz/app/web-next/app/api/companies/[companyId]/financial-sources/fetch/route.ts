// POST /api/companies/[companyId]/financial-sources/fetch — run the overseas
// fetch pipeline for a resolved source identifier (design §4, §9.1, §10.2).
// analyst+. Idempotency-Key supported; duplicate same-company/source runs within
// 24h return the existing successful attempt. 429 + Retry-After on rate-limit /
// request-budget exhaustion. Audits STARTED / COMPLETED / FAILED.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { checkSourceFetchable, getRegistryRecord } from "../../../../../../lib/financial-source-registry.ts";
import {
  executeOverseasFetch,
  idempotencyReplayResponse,
  lookupOverseasIdempotency,
  overseasRequestHash,
  persistIdempotentResponse,
  readOverseasIdempotencyKey,
} from "../../../../../../lib/overseas-financial-api.ts";
import {
  listFetchAttempts,
  lookupSourceByCode,
} from "../../../../../../../../db/repositories/overseas-financial.repository.ts";

export async function POST(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Financial-source fetch requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { companyId } = await params;
  const db = getDb();
  const company = db.query("SELECT id FROM md_company WHERE id = ?").get(companyId);
  if (!company) return fail(404, "NOT_FOUND", "Company not found.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "BAD_REQUEST", "Request body must be a JSON object.");
  }
  const sourceCode = typeof body.source_code === "string" ? body.source_code.trim().toLowerCase() : "";
  if (!sourceCode) return fail(400, "BAD_REQUEST", "source_code is required.");
  if (!getRegistryRecord(sourceCode)) {
    return fail(422, "NO_OFFICIAL_SOURCE", `Unknown source_code: ${sourceCode}`, {
      reason_code: "NO_OFFICIAL_SOURCE",
    });
  }
  const fetchable = checkSourceFetchable(sourceCode);
  if (!fetchable.allowed) {
    return fail(422, "SOURCE_NOT_ENABLED", `Source ${sourceCode} is ${fetchable.record?.tierState ?? "missing"}.`, {
      reason_code: fetchable.reasonCode,
    });
  }
  const source = lookupSourceByCode(db, sourceCode);
  if (!source) return fail(422, "NO_OFFICIAL_SOURCE", `md_source row missing for ${sourceCode}`);
  const now = new Date().toISOString();
  const requestHash = overseasRequestHash("overseas_financial.fetch", companyId, body);
  const idemKey = readOverseasIdempotencyKey(request);
  if (idemKey) {
    const look = lookupOverseasIdempotency(db, {
      actor: auth.auth.userId,
      route: "overseas_financial.fetch",
      companyId,
      key: idemKey,
      requestHash,
      now,
    });
    if (look.kind === "conflict") {
      return fail(409, "IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used with a different body.");
    }
    if (look.kind === "replay") return idempotencyReplayResponse(look.response);
  }

  const link = db
    .query(`SELECT l.* FROM company_financial_source_link l WHERE l.company_id = ? AND l.source_id = ?`)
    .get(companyId, source.id) as {
    resolution_state: string;
    identifier_kind: string | null;
    identifier_value: string | null;
    last_failure_code: string | null;
  } | null;
  if (link?.resolution_state !== "resolved" || !link.identifier_value) {
    const state = link?.resolution_state ?? "unresolved";
    const code =
      state === "ambiguous"
        ? "IDENTIFIER_AMBIGUOUS"
        : state === "no_official_source"
          ? "NO_OFFICIAL_SOURCE"
          : (link?.last_failure_code ?? "IDENTIFIER_NOT_FOUND");
    return fail(422, code, `Source identifier is not resolved (state=${state}).`, {
      resolution_state: state,
      reason_code: link?.last_failure_code ?? code,
    });
  }
  const cik = link.identifier_kind === "cik" ? link.identifier_value : link.identifier_value;
  // Same company/source/period duplicate run returns the existing attempt.
  const prior = listFetchAttempts(db, companyId, source.id)
    .filter((a) => a.resource_key === cik && (a.outcome_code === "OK" || a.outcome_code === "PARTIAL_COVERAGE"))
    .filter((a) => {
      const at = String(a.created_at ?? a.attempted_at ?? "");
      return !Number.isNaN(Date.parse(at)) && Date.parse(now) - Date.parse(at) < 24 * 60 * 60 * 1000;
    })
    .sort((a, b) => String(b.attempted_at ?? "").localeCompare(String(a.attempted_at ?? "")));
  if (prior.length > 0 && !idemKey) {
    const a = prior[0];
    return ok(
      {
        attempt_id: a.id,
        status: "completed",
        outcome_code: a.outcome_code,
        outcome_detail: a.outcome_detail ?? null,
        fact_count: a.fact_count ?? 0,
        derived_count: a.derived_count ?? 0,
      },
      200,
      { reused_attempt: true },
    );
  }

  appendAudit(db, {
    actor: auth.auth.userId,
    action: "FINANCIAL_SOURCE_FETCH_STARTED",
    target: `${companyId}:${sourceCode}:${cik}`,
    now,
  });
  const result = await executeOverseasFetch({
    db,
    companyId,
    cik,
    sourceCode,
    actor: auth.auth.userId,
    now,
  });
  const auditAction =
    result.status === "completed" ? "FINANCIAL_SOURCE_FETCH_COMPLETED" : "FINANCIAL_SOURCE_FETCH_FAILED";
  appendAudit(db, {
    actor: auth.auth.userId,
    action: auditAction,
    target: `${companyId}:${sourceCode}:${result.attemptId ?? "none"}:${result.outcomeCode}`,
    now: new Date().toISOString(),
  });

  const payload = {
    attempt_id: result.attemptId,
    status: result.status,
    outcome_code: result.outcomeCode,
    outcome_detail: result.outcomeDetail,
    fact_count: result.factCount,
    derived_count: result.derivedCount,
  };
  if (result.outcomeCode === "REQUEST_BUDGET_EXHAUSTED" || result.outcomeCode === "FETCH_RATE_LIMITED") {
    const res = fail(
      result.outcomeCode === "REQUEST_BUDGET_EXHAUSTED" ? 429 : 429,
      result.outcomeCode,
      result.outcomeDetail ?? result.outcomeCode,
      { ...payload, reason_code: result.outcomeCode },
    );
    res.headers.set("Retry-After", "60");
    return res;
  }
  const response = ok(payload, 200, {
    outcome_code: result.outcomeCode,
    fact_count: result.factCount,
    derived_count: result.derivedCount,
  });
  return persistIdempotentResponse(
    db,
    {
      actor: auth.auth.userId,
      route: "overseas_financial.fetch",
      companyId,
      key: idemKey,
      requestHash,
      now,
    },
    response,
  );
}
