// POST /api/companies/[companyId]/financial-sources/resolve — deterministic
// entity resolution (design §3, §9.1). analyst+. Records an append-only
// resolution attempt + audit FINANCIAL_SOURCE_RESOLUTION_ATTEMPT; optional
// Idempotency-Key replays the same response for 24h.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import {
  getRegistryRecord,
  resolveEligibleSources,
  type CompanyJurisdictionHints,
} from "../../../../../../lib/financial-source-registry.ts";
import { resolveCompanyIdentifier, normalizeCik } from "../../../../../../lib/overseas-entity-resolution.ts";
import {
  applyResolutionDecision,
  listResolutionAttempts,
} from "../../../../../../../../db/repositories/overseas-financial.repository.ts";
import {
  getCompanyHintsRow,
  hintsFromRow,
  idempotencyReplayResponse,
  lookupOverseasIdempotency,
  overseasRequestHash,
  persistIdempotentResponse,
  readOverseasIdempotencyKey,
  sourceIdForCode,
} from "../../../../../../lib/overseas-financial-api.ts";

export async function POST(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Financial-source resolution requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { companyId } = await params;
  const db = getDb();
  const company = getCompanyHintsRow(db, companyId);
  if (!company) return fail(404, "NOT_FOUND", "Company not found.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body !== null && (typeof body !== "object" || Array.isArray(body))) {
    return fail(400, "BAD_REQUEST", "Request body must be a JSON object.");
  }
  const rawBody = body ?? {};
  const requestHash = overseasRequestHash("overseas_financial.resolve", companyId, rawBody);
  const idemKey = readOverseasIdempotencyKey(request);
  const now = new Date().toISOString();
  if (idemKey) {
    const look = lookupOverseasIdempotency(db, {
      actor: auth.auth.userId,
      route: "overseas_financial.resolve",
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

  const requestedSourceCode =
    typeof rawBody.source_code === "string" && rawBody.source_code.trim()
      ? rawBody.source_code.trim().toLowerCase()
      : null;
  if (requestedSourceCode) {
    const rec = getRegistryRecord(requestedSourceCode);
    if (!rec) {
      return fail(422, "NO_OFFICIAL_SOURCE", `Unknown source_code: ${requestedSourceCode}`, {
        reason_code: "NO_OFFICIAL_SOURCE",
      });
    }
    if (rec.tierState !== "enabled") {
      return fail(422, "SOURCE_NOT_ENABLED", `Source ${requestedSourceCode} is ${rec.tierState}.`, {
        reason_code: "SOURCE_DISABLED",
      });
    }
  }

  const baseHints = hintsFromRow(company) as CompanyJurisdictionHints;
  const incomingHints =
    rawBody.hints && typeof rawBody.hints === "object" && !Array.isArray(rawBody.hints)
      ? (rawBody.hints as Record<string, unknown>)
      : {};
  const topLevel: Record<string, unknown> = {};
  for (const k of ["country_iso", "ticker", "exchange", "listing_jurisdictions", "cik"]) {
    if (k in rawBody) topLevel[k] = rawBody[k];
  }
  const merged: Record<string, unknown> = { ...baseHints, ...incomingHints, ...topLevel };
  const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const resolutionInput = {
    ...(requestedSourceCode ? { source_code: requestedSourceCode } : {}),
    country_iso: strOrNull(merged.country_iso),
    ticker: strOrNull(merged.ticker),
    exchange: strOrNull(merged.exchange),
    listing_jurisdictions: Array.isArray(merged.listing_jurisdictions)
      ? merged.listing_jurisdictions.filter((x): x is string => typeof x === "string")
      : null,
    ...(typeof merged.cik === "string" && merged.cik ? { cik: merged.cik } : {}),
  };

  const preliminarySource = requestedSourceCode ?? resolveEligibleSources(resolutionInput).primary?.sourceCode ?? null;
  const preliminarySourceId = sourceIdForCode(db, preliminarySource);
  const bodyCandidates = Array.isArray(rawBody.candidates)
    ? (rawBody.candidates as Array<Record<string, unknown>>)
    : [];
  let storedCandidates: unknown[] = [];
  if (preliminarySourceId) {
    const link = db
      .query("SELECT candidates_json FROM company_financial_source_link WHERE company_id = ? AND source_id = ?")
      .get(companyId, preliminarySourceId) as { candidates_json: string | null } | undefined;
    if (link?.candidates_json) {
      try {
        const parsed = JSON.parse(link.candidates_json);
        if (Array.isArray(parsed)) storedCandidates = parsed;
      } catch {
        storedCandidates = [];
      }
    }
  }
  const candidates: Array<Record<string, unknown>> = [...storedCandidates, ...bodyCandidates] as Array<
    Record<string, unknown>
  >;
  // Explicit CIK hint is a confirmed identifier; represent it as the sole candidate
  // when the caller has not supplied a candidate list.
  const cikHint = normalizeCik(typeof merged.cik === "string" ? merged.cik : null);
  if (candidates.length === 0 && cikHint) {
    candidates.push({
      name: company.name_en ?? company.name_ko,
      identifierKind: "cik",
      identifierValue: cikHint,
    });
  }
  const normalizedCandidates = candidates.map((c) => ({
    name: String(c.name ?? ""),
    identifierKind: String(c.identifierKind ?? c.identifier_kind ?? ""),
    identifierValue: String(c.identifierValue ?? c.identifier_value ?? ""),
    exchange: (c.exchange as string | null | undefined) ?? null,
    ticker: (c.ticker as string | null | undefined) ?? null,
    formerName: Boolean(c.formerName ?? c.former_name),
    successor: Boolean(c.successor),
    predecessor: Boolean(c.predecessor),
    scoreLabel: (c.scoreLabel as string | undefined) ?? undefined,
  }));

  const decision = resolveCompanyIdentifier({
    hints: resolutionInput,
    companyName: company.name_en ?? company.name_ko,
    sourceCode: requestedSourceCode,
    candidates: normalizedCandidates,
    lookupMeta:
      rawBody.lookup_meta && typeof rawBody.lookup_meta === "object"
        ? (rawBody.lookup_meta as {
            parentOnly?: boolean;
            privateCompany?: boolean;
            spacSuccessorPredecessor?: boolean;
          })
        : undefined,
  });

  const decisionSourceId = sourceIdForCode(db, decision.sourceCode);
  if (decision.resolutionState === "resolved" && decisionSourceId && decision.identifier) {
    const existing = db
      .query(
        `SELECT id, company_id FROM company_financial_source_link
          WHERE source_id = ? AND identifier_kind = ? AND identifier_value = ? AND resolution_state = 'resolved' AND company_id <> ?`,
      )
      .get(decisionSourceId, decision.identifier.kind, decision.identifier.value, companyId) as
      | { id: string; company_id: string }
      | undefined;
    if (existing) {
      return fail(409, "BAD_REQUEST", "This identifier is already resolved to another company.", {
        conflict_link_id: existing.id,
        conflict_company_id: existing.company_id,
      });
    }
  }
  const applied = applyResolutionDecision(db, {
    companyId,
    sourceId: decisionSourceId,
    resolutionInput,
    decision: {
      resolutionState: decision.resolutionState,
      resolutionPath: decision.resolutionPath,
      sourceCode: decision.sourceCode,
      reasonCode: decision.reasonCode,
      outcomeDetail: decision.outcomeDetail,
      identifier: decision.identifier,
      candidates: decision.candidates,
    },
    actor: auth.auth.userId,
    attemptedAt: now,
  });
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "FINANCIAL_SOURCE_RESOLUTION_ATTEMPT",
    target: `${companyId}:${decision.sourceCode ?? "-"}:${decision.reasonCode ?? "RESOLVED"}`,
    now,
  });

  const link = {
    source_code: decision.sourceCode,
    resolution_state: decision.resolutionState,
    resolution_path: decision.resolutionPath,
    identifier_kind: decision.identifier?.kind ?? null,
    identifier_value: decision.identifier?.value ?? null,
    candidates: decision.candidates,
    failure_code: decision.reasonCode,
    failure_detail: decision.outcomeDetail,
    resolved_by: decision.resolutionState === "resolved" ? auth.auth.userId : null,
    resolved_at: decision.resolutionState === "resolved" ? now : null,
    link_id: applied.linkId,
  };
  const attempts = listResolutionAttempts(db, companyId, decisionSourceId ?? undefined);
  const response = ok({ link, attempts }, 200, {
    resolution_state: decision.resolutionState,
    source_code: decision.sourceCode,
  });
  return persistIdempotentResponse(
    db,
    {
      actor: auth.auth.userId,
      route: "overseas_financial.resolve",
      companyId,
      key: idemKey,
      requestHash,
      now,
    },
    response,
  );
}
