// POST /api/companies/[companyId]/financial-sources/choose — human identifier
// pick from the stored candidate list (design §3.2, §9.1). analyst+;
// CANDIDATE_NOT_LISTED (422) when the chosen value is not in candidates.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { getRegistryRecord } from "../../../../../../lib/financial-source-registry.ts";
import {
  CandidateNotListedError,
  chooseIdentifierCandidate,
  findResolvedIdentifierConflict,
  normalizeIdentifierValue,
  type IdentifierCandidate,
} from "../../../../../../lib/overseas-entity-resolution.ts";
import {
  applyResolutionDecision,
  lookupSourceByCode,
} from "../../../../../../../../db/repositories/overseas-financial.repository.ts";
import {
  idempotencyReplayResponse,
  lookupOverseasIdempotency,
  overseasRequestHash,
  persistIdempotentResponse,
  readOverseasIdempotencyKey,
} from "../../../../../../lib/overseas-financial-api.ts";

export async function POST(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Choosing an identifier requires the analyst role or higher.",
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
  const identifierKind = typeof body.identifier_kind === "string" ? body.identifier_kind.trim().toLowerCase() : "";
  const identifierValueRaw = typeof body.identifier_value === "string" ? body.identifier_value.trim() : "";
  if (!sourceCode || !identifierKind || !identifierValueRaw) {
    return fail(400, "BAD_REQUEST", "source_code, identifier_kind and identifier_value are required.");
  }
  if (!getRegistryRecord(sourceCode)) {
    return fail(400, "BAD_REQUEST", `Unknown source_code: ${sourceCode}`);
  }
  const now = new Date().toISOString();
  const requestHash = overseasRequestHash("overseas_financial.choose", companyId, body);
  const idemKey = readOverseasIdempotencyKey(request);
  if (idemKey) {
    const look = lookupOverseasIdempotency(db, {
      actor: auth.auth.userId,
      route: "overseas_financial.choose",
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
  const source = lookupSourceByCode(db, sourceCode);
  if (!source) return fail(404, "NOT_FOUND", "Source not found.");
  const linkRow = db
    .query("SELECT * FROM company_financial_source_link WHERE company_id = ? AND source_id = ?")
    .get(companyId, source.id) as {
    candidates_json: string | null;
    resolution_state: string;
    resolution_request_json: string | null;
  } | null;
  let candidates: IdentifierCandidate[] = [];
  if (linkRow?.candidates_json) {
    try {
      const parsed = JSON.parse(linkRow.candidates_json);
      if (Array.isArray(parsed)) {
        candidates = parsed.map((c) => {
          const raw = c as Record<string, unknown>;
          return {
            name: String(raw.name ?? ""),
            identifierKind: String(raw.identifierKind ?? raw.identifier_kind ?? ""),
            identifierValue: String(raw.identifierValue ?? raw.identifier_value ?? ""),
            exchange: (raw.exchange as string | null | undefined) ?? null,
            ticker: (raw.ticker as string | null | undefined) ?? null,
            formerName: Boolean(raw.formerName ?? raw.former_name),
            successor: Boolean(raw.successor),
            predecessor: Boolean(raw.predecessor),
            scoreLabel: raw.scoreLabel as string | undefined,
          };
        });
      }
    } catch {
      candidates = [];
    }
  }
  let decision: ReturnType<typeof chooseIdentifierCandidate>;
  try {
    decision = chooseIdentifierCandidate({
      sourceCode,
      candidates,
      identifierKind,
      identifierValue: identifierValueRaw,
      actor: auth.auth.userId,
    });
  } catch (err) {
    if (err instanceof CandidateNotListedError) {
      return fail(422, "CANDIDATE_NOT_LISTED", "chosen identifier is not in the stored candidate list");
    }
    throw err;
  }
  const normalizedValue = normalizeIdentifierValue(identifierKind, identifierValueRaw);
  const existingLinks = db
    .query(
      "SELECT id, company_id, source_id, identifier_kind, identifier_value, resolution_state FROM company_financial_source_link",
    )
    .all() as Array<{
    id: string;
    company_id: string;
    source_id: string;
    identifier_kind: string | null;
    identifier_value: string | null;
    resolution_state: string;
  }>;
  if (normalizedValue) {
    const conflict = findResolvedIdentifierConflict(existingLinks, {
      companyId,
      sourceId: source.id,
      identifierKind,
      identifierValue: normalizedValue,
    });
    if (conflict.conflict) {
      return fail(409, "BAD_REQUEST", "This identifier is already resolved to another company.", {
        conflict_link_id: conflict.linkId,
      });
    }
  }
  let resolutionInput: unknown = { source_code: sourceCode };
  if (linkRow?.resolution_request_json) {
    try {
      resolutionInput = JSON.parse(linkRow.resolution_request_json);
    } catch {
      /* keep minimal input */
    }
  }
  let applied: { attemptId: string; linkId: string | null };
  try {
    applied = applyResolutionDecision(db, {
      companyId,
      sourceId: source.id,
      resolutionInput,
      decision: {
        resolutionState: "resolved",
        resolutionPath: "human",
        sourceCode,
        reasonCode: null,
        outcomeDetail: typeof body.idempotency_note === "string" ? body.idempotency_note : null,
        identifier: decision.identifier,
        candidates: decision.candidates,
      },
      actor: auth.auth.userId,
      attemptedAt: now,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "resolution failed";
    if (/UNIQUE constraint failed/i.test(message)) {
      return fail(409, "BAD_REQUEST", "This identifier is already resolved to another company.");
    }
    throw err;
  }
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "FINANCIAL_SOURCE_RESOLUTION_ATTEMPT",
    target: `${companyId}:${sourceCode}:RESOLVED`,
    now,
  });
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "FINANCIAL_SOURCE_IDENTIFIER_CHOSEN",
    target: `${companyId}:${sourceCode}:${decision.identifier?.kind}:${decision.identifier?.value}`,
    now,
  });
  const response = ok(
    {
      link: {
        source_code: sourceCode,
        resolution_state: "resolved",
        resolution_path: "human",
        identifier_kind: decision.identifier?.kind ?? identifierKind,
        identifier_value: decision.identifier?.value ?? normalizedValue,
        resolved_by: auth.auth.userId,
        resolved_at: now,
        link_id: applied.linkId,
      },
      attempt_id: applied.attemptId,
    },
    200,
  );
  return persistIdempotentResponse(
    db,
    {
      actor: auth.auth.userId,
      route: "overseas_financial.choose",
      companyId,
      key: idemKey,
      requestHash,
      now,
    },
    response,
  );
}
