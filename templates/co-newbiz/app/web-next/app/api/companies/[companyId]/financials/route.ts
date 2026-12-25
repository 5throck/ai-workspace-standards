// GET /api/companies/[companyId]/financials — the company financials screen
// payload (ADR-0116 Phase 1): latest-revision facts, the derived analysis
// (reusing ADR-0093's deterministic deriveFinancialAnalysis), the commentary
// layer, and the subject-company WACC reference card (computeWaccReference via
// toCompanyWaccReferencePayload). Beta is an explicit N/A placeholder until
// KRX data-use approval.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { fail, notFound, ok } from "../../../../../lib/envelope.ts";
import { getCompanyFinancialFacts, factRowsToDartItems } from "../../../../../lib/dart-financial-facts.ts";
import { deriveFinancialAnalysis } from "../../../../../lib/company-financials.ts";
import { computeWaccReference } from "../../../../../../../db/lib/wacc-reference.ts";
import { toCompanyWaccReferencePayload } from "../../../../../lib/company-wacc-reference.ts";
import { buildFinancialCommentary } from "../../../../../lib/financial-commentary.ts";
import { listEligibleStatementFacts } from "../../../../../lib/financial-statement-facts.ts";
import {
  computeMissingStatementAccounts,
  currencyConsistency,
  toProvenanceFact,
} from "../../../../../lib/overseas-financial-api.ts";

export async function GET(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { companyId } = await params;
  const db = getDb();
  let facts: ReturnType<typeof getCompanyFinancialFacts>;
  try {
    facts = getCompanyFinancialFacts(db, companyId);
  } catch {
    return notFound();
  }
  // Overseas verified-statement provenance (§6.1, §9.1): facts read through the
  // seam only; each carries source/filing/currency/standard/stated-derived.
  const url = new URL(request.url);
  const periodEnd = url.searchParams.get("period_end")?.trim() || undefined;
  const accountCode = url.searchParams.get("account_code")?.trim() || undefined;
  const currency = url.searchParams.get("currency")?.trim().toUpperCase() || undefined;
  const includeDerivedRaw = url.searchParams.get("include_derived");
  const includeDerived =
    includeDerivedRaw === null ? true : !(includeDerivedRaw === "false" || includeDerivedRaw === "0");
  const cursor = url.searchParams.get("cursor");
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw === null ? 50 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit <= 0 || limit > 200) {
    return fail(400, "BAD_REQUEST", "limit must be an integer between 1 and 200.");
  }
  let offset = 0;
  if (cursor) {
    try {
      const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { offset?: number };
      if (!Number.isInteger(decoded.offset) || (decoded.offset as number) < 0) throw new Error("bad cursor");
      offset = decoded.offset as number;
    } catch {
      return fail(400, "BAD_REQUEST", "Invalid cursor.");
    }
  }
  const eligibleFacts = listEligibleStatementFacts(db, {
    companyId,
    accountCode,
    periodEnd,
    currency,
    includeDerived,
    monetaryOnly: false,
  });
  const allProvenance = eligibleFacts.map(toProvenanceFact);
  const provenanceFacts = allProvenance.slice(offset, offset + limit);
  const nextOffset = offset + provenanceFacts.length;
  const nextCursor =
    nextOffset < allProvenance.length
      ? Buffer.from(JSON.stringify({ offset: nextOffset }), "utf8").toString("base64url")
      : null;
  const linkFailure = db
    .query(
      `SELECT l.last_failure_code
         FROM company_financial_source_link l
        WHERE l.company_id = ? AND l.last_failure_code IS NOT NULL
        ORDER BY l.updated_at DESC LIMIT 1`,
    )
    .get(companyId) as { last_failure_code: string } | undefined;
  const missing = computeMissingStatementAccounts(
    allProvenance.map((f) => f.accountCode),
    linkFailure?.last_failure_code ?? null,
    { hasAnyFacts: allProvenance.length > 0, accountCodeFilter: accountCode ?? null },
  );
  const currencyMeta = currencyConsistency(allProvenance);
  const analysis = deriveFinancialAnalysis({
    corpCode: facts.company.dart_corp_code ?? "",
    found: facts.rows.length > 0,
    items: factRowsToDartItems(facts.rows),
    yearly: [],
  } as Parameters<typeof deriveFinancialAnalysis>[0]);
  const commentary = buildFinancialCommentary(analysis, "target");

  // Subject-company WACC reference — single source: computeWaccReference
  // (ECOS Rf/spread, DART D/E); beta stays a placeholder until KRX approval.
  const latestYear = analysis.years[analysis.years.length - 1] ?? null;
  let ref: ReturnType<typeof computeWaccReference> | null = null;
  try {
    ref = computeWaccReference(db, companyId);
  } catch {
    ref = null;
  }
  const waccReference = toCompanyWaccReferencePayload(ref, {
    subject: { id: facts.company.id, name_ko: facts.company.name_ko },
    latestYear,
  });

  return ok(
    {
      company: facts.company,
      latest_sync_at: facts.latest_sync_at,
      financials: facts.rows,
      analysis,
      commentary,
      wacc_reference: waccReference,
      facts: provenanceFacts,
      missing,
      meta: {
        currency_consistency: currencyMeta,
        next_cursor: nextCursor,
      },
    },
    200,
    {
      financial_count: facts.rows.length,
      facts_count: provenanceFacts.length,
      next_cursor: nextCursor,
      currency_consistency: currencyMeta,
    },
  );
}
